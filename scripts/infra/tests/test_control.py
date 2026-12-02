import copy
from datetime import datetime
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control import ACCOUNT, REGION, Controller, Terraform, AWS, OutsideWindow, guard_plan, phase, publish, task_definition

CONFIG = {"cluster": "chatapp-ecs", "service": "service", "db_identifier": "db", "target_group_arn": "tg", "vpc_id": "vpc", "app_route_table_id": "rtb-app",
          "log_group": "/ecs/nginx-task", "execution_role_arn": "execution", "task_role_arn": "task"}
ARN = f"arn:aws:ecs:{REGION}:{ACCOUNT}:task-definition/chatapp:1"


class FakeAWS:
    def __init__(self, events):
        self.events = events
        self.db = "stopped"
        self.s = {"status": "ACTIVE", "desiredCount": 0, "runningCount": 0, "pendingCount": 0,
                  "taskDefinition": ARN, "loadBalancers": [], "deployments": [{"rolloutState": "COMPLETED"}]}
        self.lb = False
        self.sequence = 0

    def parameter(self, name):
        return {"task_definition_arn": ARN, "sequence": self.sequence}

    def call(self, service, op, payload=None):
        payload = payload or {}
        self.events.append((op, copy.deepcopy(payload)))
        if op == "describe-services": return {"services": [copy.deepcopy(self.s)]}
        if op == "describe-db-instances": return {"DBInstances": [{"DBInstanceStatus": self.db}]}
        if op == "start-db-instance": self.db = "available"
        elif op == "stop-db-instance": self.db = "stopped"
        elif op == "update-service":
            self.s.update({k: v for k, v in payload.items() if k not in {"cluster", "service"}})
            self.s["runningCount"] = self.s["desiredCount"]
        elif op == "list-tasks": return {"taskArns": []}
        elif op == "describe-target-groups": return {"TargetGroups": [{"LoadBalancerArns": ["lb"] if self.lb else []}]}
        elif op == "describe-load-balancers": return {"LoadBalancers": [{"State": {"Code": "active"}}]}
        elif op == "describe-nat-gateways": return {"NatGateways": [{"NatGatewayId": "nat-new", "State": "available" if self.lb else "deleted"}]}
        elif op == "describe-route-tables": return {"RouteTables": [{"Routes": [{"DestinationCidrBlock": "0.0.0.0/0", "NatGatewayId": "nat-new", "State": "active"}] if self.lb else []}]}
        elif op == "describe-addresses": return {"Addresses": []}
        elif op == "describe-target-health": return {"TargetHealthDescriptions": [{"TargetHealth": {"State": "healthy"}}]}
        elif op == "register-task-definition": return {"taskDefinition": {"taskDefinitionArn": ARN}}
        elif op == "put-parameter": pass
        else: raise AssertionError(op)
        return {}


class FakeTF:
    def __init__(self, aws): self.aws = aws
    def reconcile(self, enabled):
        self.aws.events.append(("terraform", enabled))
        self.aws.lb = enabled


class ControlTests(unittest.TestCase):
    def setup_controller(self, at="2026-12-01T06:00:00+09:00"):
        events = []
        aws = FakeAWS(events)
        controller = Controller(aws, CONFIG, FakeTF(aws), clock=lambda: datetime.fromisoformat(at), sleep=lambda _: self.fail("unexpected wait"))
        return controller, aws, events

    def test_calendar_boundaries(self):
        for date, expected in [("2026-12-01T05:59:59+09:00", "off"), ("2026-12-01T06:00:00+09:00", "prepare"),
                               ("2026-12-01T06:59:59+09:00", "prepare"), ("2026-12-01T07:00:00+09:00", "open"),
                               ("2026-12-05T18:59:59+09:00", "open"), ("2026-12-05T19:00:00+09:00", "off"),
                               ("2026-12-06T06:00:00+09:00", "off"), ("2026-12-06T12:00:00+09:00", "off"),
                               ("2026-12-06T21:00:00+00:00", "prepare")]:
            with self.subTest(date=date): self.assertEqual(phase(datetime.fromisoformat(date)), expected)

    def test_start_waits_for_dependencies_and_attaches_before_scaling(self):
        c, aws, events = self.setup_controller()
        c.start()
        operations = [op for op, _ in events]
        self.assertLess(operations.index("start-db-instance"), operations.index("terraform"))
        writes = [(op, p) for op, p in events if op == "update-service"]
        self.assertEqual(writes[0][1]["loadBalancers"][0]["targetGroupArn"], "tg")
        self.assertNotIn("desiredCount", writes[0][1])
        self.assertEqual(writes[-1][1]["desiredCount"], 1)
        self.assertEqual(aws.db, "available")

    def test_stop_detaches_before_deleting_runtime_and_retains_service(self):
        c, aws, events = self.setup_controller()
        c.start(); events.clear(); c.stop()
        updates = [(i, p) for i, (op, p) in enumerate(events) if op == "update-service"]
        deletion = next(i for i, e in enumerate(events) if e == ("terraform", False))
        self.assertEqual(updates[0][1]["desiredCount"], 0)
        self.assertEqual(updates[1][1]["loadBalancers"], [])
        self.assertLess(updates[1][0], deletion)
        self.assertEqual(aws.s["status"], "ACTIVE")
        self.assertEqual(aws.db, "stopped")

    def test_storage_optimization_can_serve_and_deploy_after_dependency_checks(self):
        c, aws, events = self.setup_controller("2026-12-01T10:00:00+09:00")
        aws.db = "storage-optimization"
        c.start()
        self.assertEqual(aws.s["desiredCount"], 1)
        self.assertFalse(any(op == "start-db-instance" for op, _ in events))
        events.clear(); self.publish(c, aws)
        updates = [p for op, p in events if op == "update-service"]
        self.assertEqual(len(updates), 1)
        self.assertNotIn("desiredCount", updates[0])

    def test_unknown_database_state_does_not_create_runtime(self):
        c, aws, events = self.setup_controller()
        aws.db = "inaccessible-encryption-credentials"
        with self.assertRaisesRegex(RuntimeError, "RDS cannot start"): c.start()
        self.assertNotIn(("terraform", True), events)

    def test_stopping_twice_is_safe(self):
        c, aws, events = self.setup_controller()
        c.stop(); c.stop()
        self.assertFalse(any(op in {"update-service", "start-db-instance", "stop-db-instance"} for op, _ in events))

    def test_sunday_reconcile_only_stops(self):
        c, aws, events = self.setup_controller("2026-12-06T07:00:00+09:00")
        c.reconcile()
        self.assertNotIn(("terraform", True), events)
        self.assertFalse(any(p.get("desiredCount") == 1 for op, p in events if op == "update-service"))

    def test_start_rejected_after_close(self):
        c, _, events = self.setup_controller("2026-12-01T19:00:00+09:00")
        with self.assertRaises(OutsideWindow): c.start()
        self.assertEqual(events, [])

    def test_window_closing_mid_start_triggers_cleanup(self):
        c, aws, events = self.setup_controller()
        def create_then_close(enabled):
            aws.lb = enabled
            events.append(("terraform", enabled))
            c.clock = lambda: datetime.fromisoformat("2026-12-01T19:01:00+09:00")
        c.tf.reconcile = create_then_close
        with self.assertRaises(OutsideWindow): c.reconcile()
        self.assertIn(("terraform", False), events)
        self.assertEqual(aws.s["desiredCount"], 0)
        self.assertEqual(aws.db, "stopped")

    def test_drain_failure_keeps_nat_and_database(self):
        c, aws, events = self.setup_controller()
        c.drain = Mock(side_effect=RuntimeError("tasks still running"))
        with self.assertRaises(RuntimeError): c.stop()
        self.assertEqual(events, [])

    def test_runtime_delete_failure_still_stops_db(self):
        c, aws, _ = self.setup_controller(); aws.db = "available"
        c.tf.reconcile = Mock(side_effect=RuntimeError("ALB busy"))
        with self.assertRaises(RuntimeError): c.stop()
        self.assertEqual(aws.db, "stopped")

    def test_rollback_is_not_success(self):
        c, aws, _ = self.setup_controller(); c.start()
        aws.s["taskDefinition"] = "old"
        self.assertFalse(c.healthy(ARN))

    def test_publish_at_night_never_updates_service(self):
        c, aws, events = self.setup_controller("2026-12-01T23:00:00+09:00")
        aws.s["desiredCount"] = 1
        self.publish(c, aws)
        self.assertTrue(any(op == "register-task-definition" for op, _ in events))
        self.assertFalse(any(op == "update-service" for op, _ in events))

    def test_publish_stopped_service_during_day_never_starts(self):
        c, aws, events = self.setup_controller("2026-12-01T10:00:00+09:00")
        self.publish(c, aws)
        self.assertFalse(any(op == "update-service" for op, _ in events))

    def test_publish_running_service_uses_new_revision_without_count(self):
        c, aws, events = self.setup_controller("2026-12-01T10:00:00+09:00")
        c.start(); events.clear(); self.publish(c, aws)
        updates = [p for op, p in events if op == "update-service"]
        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0]["taskDefinition"], ARN)
        self.assertNotIn("desiredCount", updates[0])

    def test_older_build_cannot_replace_newer_release(self):
        c, aws, events = self.setup_controller(); aws.sequence = 10
        self.publish(c, aws)
        self.assertEqual(events, [])

    def publish(self, c, aws):
        images = [f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{name}@sha256:" + "a" * 64 for name in ["rails-api", "nginx"]]
        publish(aws, CONFIG, *images, "a" * 40, 1, c)

    def test_task_secrets_are_references_only(self):
        images = [f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{name}@sha256:" + "a" * 64 for name in ["rails-api", "nginx"]]
        task = task_definition(CONFIG, *images)
        rails = task["containerDefinitions"][0]
        self.assertEqual({s["name"] for s in rails["secrets"]}, {"DATABASE_URL", "SECRET_KEY_BASE", "BFF_SHARED_TOKEN", "DEVISE_JWT_SECRET_KEY"})
        self.assertNotIn("DATABASE_URL", {s["name"] for s in rails["environment"]})
        with self.assertRaises(ValueError): task_definition(CONFIG, "rails:latest", "nginx:latest")

    def test_permanent_replacement_guard(self):
        plan = {"resource_changes": [{"address": "aws_db_instance.main", "type": "aws_db_instance", "change": {"actions": ["create", "delete"]}}]}
        with self.assertRaises(RuntimeError): guard_plan(plan, "persistent")
        with self.assertRaises(RuntimeError): guard_plan(plan, "runtime")

    def test_gateway_endpoint_cannot_be_deleted_in_runtime(self):
        plan = {"resource_changes": [{"address": "aws_vpc_endpoint.bad", "type": "aws_vpc_endpoint", "change": {"actions": ["delete"], "before": {"vpc_endpoint_type": "Gateway"}}}]}
        with self.assertRaises(RuntimeError): guard_plan(plan, "runtime")

    def test_no_write_without_explicit_flag(self):
        with self.assertRaises(RuntimeError): AWS().call("rds", "stop-db-instance", {"DBInstanceIdentifier": "db"})

    def test_blackhole_route_is_not_ready(self):
        c, aws, _ = self.setup_controller(); aws.lb = True
        original = aws.call
        def response(service, op, payload=None):
            if op == "describe-route-tables":
                return {"RouteTables": [{"Routes": [{"DestinationCidrBlock": "0.0.0.0/0", "NatGatewayId": "nat-old", "State": "blackhole"}]}]}
            return original(service, op, payload)
        aws.call = response
        self.assertFalse(c.runtime_ready())

    def test_orphan_eip_is_reported_and_db_still_stops(self):
        c, aws, _ = self.setup_controller(); aws.db = "available"
        original = aws.call
        def response(service, op, payload=None):
            if op == "describe-addresses": return {"Addresses": [{"AllocationId": "eip-orphan"}]}
            return original(service, op, payload)
        aws.call = response
        with self.assertRaisesRegex(RuntimeError, "remains"): c.stop()
        self.assertEqual(aws.db, "stopped")

    def test_stopping_task_outside_running_list_delays_nat_deletion(self):
        c, aws, events = self.setup_controller(); c.start(); events.clear()
        original = aws.call
        task_state = {"lastStatus": "STOPPING"}
        def response(service, op, payload=None):
            if op == "list-tasks" and payload.get("desiredStatus") == "STOPPED":
                return {"taskArns": ["late-task"]}
            if op == "describe-tasks": return {"tasks": [dict(task_state)]}
            return original(service, op, payload)
        def finish_task(_):
            self.assertNotIn(("terraform", False), events)
            task_state["lastStatus"] = "STOPPED"
        aws.call = response
        c.sleep = finish_task
        c.stop()
        self.assertIn(("terraform", False), events)

    def test_aws_payload_is_private_temporary_file_not_argv(self):
        payload = {"Name": "/chatapp/secrets/TEST", "Value": "test-only-placeholder"}
        paths = []
        def run(cmd, **kwargs):
            uri = cmd[cmd.index("--cli-input-json") + 1]
            path = Path(uri.removeprefix("file://")); paths.append(path)
            self.assertEqual(path.stat().st_mode & 0o777, 0o600)
            self.assertEqual(json.loads(path.read_text()), payload)
            self.assertNotIn(payload["Value"], " ".join(cmd))
            return Mock(returncode=0, stdout='{"Version": 1}', stderr="")
        with patch("control.subprocess.run", side_effect=run):
            self.assertEqual(AWS(execute=True).call("ssm", "put-parameter", payload), {"Version": 1})
        self.assertFalse(paths[0].exists())


class ShutdownPlanTests(unittest.TestCase):
    def exercise(self, addresses, plan_actions):
        tf = Terraform(CONFIG, execute=True)
        inputs, applied = [], []
        def run(*args, capture=False):
            if args[0] == "init": return ""
            if args == ("show", "-json"):
                return json.dumps({"values": {"root_module": {"resources": [{"address": a} for a in addresses]}}})
            if args[0] == "plan":
                path = next(x.split("=", 1)[1] for x in args if x.startswith("-var-file="))
                inputs.append(json.loads(Path(path).read_text()))
                return ""
            if args[0] == "show":
                action = plan_actions[len(inputs) - 1]
                changes = [] if action is None else [{"type": "aws_eip", "address": "aws_eip.nat[0]", "change": {"actions": [action]}}]
                return json.dumps({"resource_changes": changes})
            if args[0] == "apply": applied.append(inputs[-1]); return ""
            raise AssertionError(args)
        tf.run = run
        return tf, inputs, applied

    def test_nat_is_removed_before_a_fresh_eip_release_plan(self):
        tf, inputs, applied = self.exercise(["aws_nat_gateway.app[0]", "aws_eip.nat[0]"], ["no-op", "delete"])
        tf.reconcile(False)
        self.assertEqual([x["retain_nat_eip"] for x in applied], [True, False])
        self.assertTrue(all(not x["enabled"] for x in inputs))

    def test_repeated_stop_does_not_allocate_an_eip(self):
        tf, inputs, applied = self.exercise([], [None])
        tf.reconcile(False)
        self.assertEqual(len(applied), 1)
        self.assertFalse(inputs[0]["retain_nat_eip"])

    def test_resume_after_nat_deletion_only_releases_remaining_eip(self):
        tf, inputs, applied = self.exercise(["aws_eip.nat[0]"], ["delete"])
        tf.reconcile(False)
        self.assertEqual(len(applied), 1)
        self.assertFalse(inputs[0]["retain_nat_eip"])

    def test_stale_state_does_not_recreate_an_externally_removed_eip(self):
        tf, inputs, applied = self.exercise(["aws_nat_gateway.app[0]", "aws_eip.nat[0]"], ["create", None])
        tf.reconcile(False)
        self.assertEqual(len(inputs), 2)
        self.assertEqual(len(applied), 1)
        self.assertFalse(applied[0]["retain_nat_eip"])

    def test_any_creation_in_final_shutdown_plan_is_rejected(self):
        tf, _, applied = self.exercise([], ["create"])
        with self.assertRaisesRegex(RuntimeError, "Shutdown must not create"): tf.reconcile(False)
        self.assertEqual(applied, [])


if __name__ == "__main__": unittest.main()
