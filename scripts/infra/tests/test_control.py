import copy
from datetime import datetime
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

# インフラ制御を、本物のAWSやTerraformを操作せずに検証するテストです。
# モック・Fake（本物の代わりに使うもの）で状態と応答を再現し、操作順序や異常時の動きを確認します。
# 1つ上のディレクトリを読み込み先に加え、テスト対象の control.py を読み込みます。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control import ACCOUNT, REGION, Controller, Terraform, AWS, OutsideWindow, guard_plan, phase, publish, task_definition

CONFIG = {"cluster": "chatapp-ecs", "service": "service", "db_identifier": "db", "target_group_arn": "tg", "vpc_id": "vpc", "public_route_table_id": "rtb-public", "internet_gateway_id": "igw", "ecs_subnet_ids": ["subnet-public"], "ecs_sg_id": "sg-ecs",
          "log_group": "/ecs/nginx-task", "execution_role_arn": "execution", "task_role_arn": "task"}
ARN = f"arn:aws:ecs:{REGION}:{ACCOUNT}:task-definition/chatapp:1"


# AWSの簡易な代用品です。RDS（DB）、ECS（コンテナ実行）、ALB（通信振り分け）の状態を持ちます。
class FakeAWS:
    def __init__(self, events):
        # events は操作履歴です。実行された順序と引数をテスト側から確認できます。
        self.events = events
        self.db = "stopped"
        self.s = {"status": "ACTIVE", "desiredCount": 0, "runningCount": 0, "pendingCount": 0,
                  "networkConfiguration": {"awsvpcConfiguration": {"subnets": ["subnet-public"], "securityGroups": ["sg-ecs"], "assignPublicIp": "ENABLED"}},
                  "taskDefinition": ARN, "loadBalancers": [], "deployments": [{"rolloutState": "COMPLETED"}]}
        self.lb = False
        self.sequence = 0

    def parameter(self, name):
        # 保存済みリリースの情報を返します。sequence は新旧を比較する連番です。
        return {"task_definition_arn": ARN, "sequence": self.sequence}

    def call(self, service, op, payload=None):
        payload = payload or {}
        # deepcopy で引数をコピーし、後から状態を変えても過去の記録が変わらないようにします。
        self.events.append((op, copy.deepcopy(payload)))
        # 操作名に応じて疑似応答を返し、起動・停止などはメモリ上の状態だけを変更します。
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
        elif op == "describe-route-tables": return {"RouteTables": [{"Routes": [{"DestinationCidrBlock": "0.0.0.0/0", "GatewayId": "igw", "State": "active"}] if self.lb else []}]}
        elif op == "describe-network-interfaces": return {"NetworkInterfaces": []}
        elif op == "describe-target-health": return {"TargetHealthDescriptions": [{"TargetHealth": {"State": "healthy"}}]}
        elif op == "register-task-definition": return {"taskDefinition": {"taskDefinitionArn": ARN}}
        elif op == "put-parameter": pass
        else: raise AssertionError(op)
        return {}


# Terraform（インフラ構成を管理するツール）の代用品で、作成・削除の履歴とALBの有無だけを変えます。
class FakeTF:
    def __init__(self, aws): self.aws = aws
    def reconcile(self, enabled):
        self.aws.events.append(("terraform", enabled))
        self.aws.lb = enabled


# test_ で始まるメソッドが実行され、assertEqual などで期待した値や状態と比較します。
class ControlTests(unittest.TestCase):
    def setup_controller(self, at="2026-12-01T06:00:00+09:00"):
        # テストごとに独立した状態と固定時刻を用意します。想定外の待機が発生したら失敗にします。
        events = []
        aws = FakeAWS(events)
        controller = Controller(aws, CONFIG, FakeTF(aws), clock=lambda: datetime.fromisoformat(at), sleep=lambda _: self.fail("unexpected wait"))
        return controller, aws, events

    def test_calendar_boundaries(self):
        # 日本時間で6時から準備、7時から営業、19時から停止、日曜は終日停止という境界を確認します。
        # 最後のUTC表記の日時も日本時間に変換されるかを確認します。subTest は失敗した日時を区別します。
        for date, expected in [("2026-12-01T05:59:59+09:00", "off"), ("2026-12-01T06:00:00+09:00", "prepare"),
                               ("2026-12-01T06:59:59+09:00", "prepare"), ("2026-12-01T07:00:00+09:00", "open"),
                               ("2026-12-05T18:59:59+09:00", "open"), ("2026-12-05T19:00:00+09:00", "off"),
                               ("2026-12-06T06:00:00+09:00", "off"), ("2026-12-06T12:00:00+09:00", "off"),
                               ("2026-12-06T21:00:00+00:00", "prepare")]:
            with self.subTest(date=date): self.assertEqual(phase(datetime.fromisoformat(date)), expected)

    def test_start_waits_for_dependencies_and_attaches_before_scaling(self):
        # DB起動→Terraformで作成→ALBへの接続→ECSの実行数を1にする、という順序を確認します。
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
        # 停止時は実行数を0にしてALBを切り離し、その後インフラを削除してDBを停止します。
        # ECSサービス自体は削除せず、次回起動に使える状態で残すことも確認します。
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
        # DBがストレージ最適化中でも利用可能として扱い、DBを再起動せず起動・リリースできるか確認します。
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
        # DBが利用できない状態ならエラーにし、ALBなどの作成へ進まないことを確認します。
        c, aws, events = self.setup_controller()
        aws.db = "inaccessible-encryption-credentials"
        with self.assertRaisesRegex(RuntimeError, "RDS cannot start"): c.start()
        self.assertNotIn(("terraform", True), events)

    def test_stopping_twice_is_safe(self):
        # 既に停止している環境で停止を繰り返しても、ECSやDBへの不要な更新を行わないことを確認します。
        c, aws, events = self.setup_controller()
        c.stop(); c.stop()
        self.assertFalse(any(op in {"update-service", "start-db-instance", "stop-db-instance"} for op, _ in events))

    def test_sunday_reconcile_only_stops(self):
        # reconcile は時刻に合わせて起動・停止を選ぶ処理です。日曜は起動しないことを確認します。
        c, aws, events = self.setup_controller("2026-12-06T07:00:00+09:00")
        c.reconcile()
        self.assertNotIn(("terraform", True), events)
        self.assertFalse(any(p.get("desiredCount") == 1 for op, p in events if op == "update-service"))

    def test_start_rejected_after_close(self):
        # 営業時間外の起動は OutsideWindow エラーとなり、AWS操作を始めないことを確認します。
        c, _, events = self.setup_controller("2026-12-01T19:00:00+09:00")
        with self.assertRaises(OutsideWindow): c.start()
        self.assertEqual(events, [])

    def test_window_closing_mid_start_triggers_cleanup(self):
        # 作成処理の途中で時刻を営業時間外に変え、途中まで作った環境を片付けることを確認します。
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

    def test_drain_failure_keeps_alb_and_database(self):
        # コンテナの停止待ちが失敗したら、使用中のALBやDBを先に止めないことを確認します。
        c, aws, events = self.setup_controller()
        c.drain = Mock(side_effect=RuntimeError("tasks still running"))
        with self.assertRaises(RuntimeError): c.stop()
        self.assertEqual(events, [])

    def test_runtime_delete_failure_still_stops_db(self):
        # ALBの削除に失敗した場合でも、独立して停止できるDBの停止は試みることを確認します。
        c, aws, _ = self.setup_controller(); aws.db = "available"
        c.tf.reconcile = Mock(side_effect=RuntimeError("ALB busy"))
        with self.assertRaises(RuntimeError): c.stop()
        self.assertEqual(aws.db, "stopped")

    def test_rollback_is_not_success(self):
        # ECSが古いタスク定義（コンテナの実行設定）に戻っていたら、新しいリリースの成功と判定しません。
        c, aws, _ = self.setup_controller(); c.start()
        aws.s["taskDefinition"] = "old"
        self.assertFalse(c.healthy(ARN))

    def test_publish_at_night_never_updates_service(self):
        # 夜間はタスク定義を登録しても、実行中のサービスは更新しないことを確認します。
        c, aws, events = self.setup_controller("2026-12-01T23:00:00+09:00")
        aws.s["desiredCount"] = 1
        self.publish(c, aws)
        self.assertTrue(any(op == "register-task-definition" for op, _ in events))
        self.assertFalse(any(op == "update-service" for op, _ in events))

    def test_publish_stopped_service_during_day_never_starts(self):
        # 日中でも停止中のサービスをリリース処理だけで勝手に起動しないことを確認します。
        c, aws, events = self.setup_controller("2026-12-01T10:00:00+09:00")
        self.publish(c, aws)
        self.assertFalse(any(op == "update-service" for op, _ in events))

    def test_publish_running_service_uses_new_revision_without_count(self):
        # 稼働中ならタスク定義を更新しますが、desiredCount（実行したいコンテナ数）は変更しません。
        c, aws, events = self.setup_controller("2026-12-01T10:00:00+09:00")
        c.start(); events.clear(); self.publish(c, aws)
        updates = [p for op, p in events if op == "update-service"]
        self.assertEqual(len(updates), 1)
        self.assertEqual(updates[0]["taskDefinition"], ARN)
        self.assertNotIn("desiredCount", updates[0])

    def test_older_build_cannot_replace_newer_release(self):
        # 保存済みの連番より古いビルドでは、登録・更新を行わないことを確認します。
        c, aws, events = self.setup_controller(); aws.sequence = 10
        self.publish(c, aws)
        self.assertEqual(events, [])

    def publish(self, c, aws):
        # ダイジェスト（イメージの内容を特定する値）付きの疑似URLを使い、連番1のリリースを再現します。
        images = [f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{name}@sha256:" + "a" * 64 for name in ["rails-api", "nginx"]]
        publish(aws, CONFIG, *images, "a" * 40, 1, c)

    def test_task_secrets_are_references_only(self):
        # 秘密情報はタスク定義に参照として設定され、DB接続情報が通常の環境変数に入らないかを確認します。
        # latest のように指す内容が変わり得るイメージ指定も拒否する想定です。
        images = [f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{name}@sha256:" + "a" * 64 for name in ["rails-api", "nginx"]]
        task = task_definition(CONFIG, *images)
        rails = task["containerDefinitions"][0]
        self.assertEqual({s["name"] for s in rails["secrets"]}, {"DATABASE_URL", "SECRET_KEY_BASE", "BFF_SHARED_TOKEN", "DEVISE_JWT_SECRET_KEY"})
        self.assertNotIn("DATABASE_URL", {s["name"] for s in rails["environment"]})
        with self.assertRaises(ValueError): task_definition(CONFIG, "rails:latest", "nginx:latest")

    def test_permanent_replacement_guard(self):
        # DBを削除して作り直す変更計画を用意し、恒久用・稼働時用のどちらの管理範囲でも拒否するか確認します。
        plan = {"resource_changes": [{"address": "aws_db_instance.main", "type": "aws_db_instance", "change": {"actions": ["create", "delete"]}}]}
        with self.assertRaises(RuntimeError): guard_plan(plan, "persistent")
        with self.assertRaises(RuntimeError): guard_plan(plan, "runtime")

    def test_gateway_endpoint_cannot_be_deleted_in_runtime(self):
        # 稼働時のインフラ操作で、恒久的なネットワーク接続用リソースを削除できないことを確認します。
        plan = {"resource_changes": [{"address": "aws_vpc_endpoint.bad", "type": "aws_vpc_endpoint", "change": {"actions": ["delete"], "before": {"vpc_endpoint_type": "Gateway"}}}]}
        with self.assertRaises(RuntimeError): guard_plan(plan, "runtime")

    def test_no_write_without_explicit_flag(self):
        # AWS操作の実行許可がない場合、DB停止は外部コマンドを呼ぶ前に拒否されます。
        with self.assertRaises(RuntimeError): AWS().call("rds", "stop-db-instance", {"DBInstanceIdentifier": "db"})

    def test_blackhole_route_is_not_ready(self):
        # 通信経路がblackhole（転送先が無効）の場合、稼働準備が整ったと判定しないことを確認します。
        c, aws, _ = self.setup_controller(); aws.lb = True
        original = aws.call
        def response(service, op, payload=None):
            if op == "describe-route-tables":
                return {"RouteTables": [{"Routes": [{"DestinationCidrBlock": "0.0.0.0/0", "GatewayId": "igw", "State": "blackhole"}]}]}
            return original(service, op, payload)
        aws.call = response
        self.assertFalse(c.runtime_ready())

    def test_orphan_task_public_ip_is_reported_and_db_still_stops(self):
        # 停止後も公開IPが残る状態を再現し、異常を報告しつつDBの停止は行うことを確認します。
        c, aws, _ = self.setup_controller(); aws.db = "available"
        original = aws.call
        def response(service, op, payload=None):
            if op == "describe-network-interfaces": return {"NetworkInterfaces": [{"Association": {"PublicIp": "203.0.113.1"}}]}
            return original(service, op, payload)
        aws.call = response
        with self.assertRaisesRegex(RuntimeError, "remains"): c.stop()
        self.assertEqual(aws.db, "stopped")

    def test_stopping_task_outside_running_list_delays_alb_deletion(self):
        # 停止予定の一覧にいるコンテナが、実際にはまだ停止途中という状況を再現します。
        # 待機処理で完全停止へ進め、それまではALBを削除しないことを確認します。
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
        # subprocess.run を差し替え、AWS CLIを実行せず引数と一時ファイルだけを調べます。
        # 0600（所有者だけが読み書き可能）、秘密値がコマンド引数にないこと、終了後の削除を確認します。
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


# Terraformの変更計画を確認し、停止中の作成や想定外のネットワーク変更を防ぐテストです。
class RuntimePlanTests(unittest.TestCase):
    def test_daily_plans_reject_ses_dns_iam_and_extra_instances(self):
        # 同じRoute53型でもメール用DNSは日次削除の対象にしません。
        addresses = [
            "aws_sesv2_email_identity.app", "aws_sesv2_configuration_set.transactional",
            "aws_sesv2_email_identity_mail_from_attributes.app", "aws_iam_role_policy.send_mail",
            "aws_ssm_parameter.email_token", "aws_route53_record.ses_dkim[0]",
            "aws_route53_record.ses_mail_from_mx", "aws_route53_record.ses_spf", "aws_route53_record.ses_dmarc",
            "aws_route53_record.api[1]", "aws_lb.other[0]",
        ]
        for address in addresses:
            for actions in [["create"], ["update"], ["delete"], ["delete", "create"], ["no-op"]]:
                with self.subTest(address=address, actions=actions), self.assertRaises(RuntimeError):
                    guard_plan({"resource_changes": [{"address": address, "type": address.split(".")[0],
                                                      "change": {"actions": actions}}]}, "runtime")

    def test_daily_plans_allow_only_the_existing_alb_listeners_and_api_dns(self):
        addresses = ["aws_lb.app[0]", "aws_lb_listener.http[0]", "aws_lb_listener.https[0]", "aws_route53_record.api[0]"]
        for action in ["create", "delete", "no-op"]:
            guard_plan({"resource_changes": [{"address": address, "type": address.split(".")[0],
                                              "change": {"actions": [action]}} for address in addresses]}, "runtime")

    def exercise(self, action):
        # 実コマンドの代わりに変更計画を返し、apply（変更の適用）が呼ばれたかをリストに記録します。
        tf = Terraform(CONFIG, execute=True)
        applied = []
        def run(*args, capture=False):
            if args[0] in {"init", "plan"}: return ""
            if args[0] == "show":
                return json.dumps({"resource_changes": [{"type": "aws_lb", "address": "aws_lb.app[0]", "change": {"actions": [action]}}]})
            if args[0] == "apply": applied.append(True); return ""
            raise AssertionError(args)
        tf.run = run
        return tf, applied

    def test_repeated_stop_is_safe(self):
        # no-op（変更なし）の計画なら、停止を繰り返しても正常に適用できることを確認します。
        tf, applied = self.exercise("no-op")
        tf.reconcile(False); tf.reconcile(False)
        self.assertEqual(len(applied), 2)

    def test_shutdown_deletes_alb(self):
        # 停止時にALBを削除する計画は許可されることを確認します。
        tf, applied = self.exercise("delete")
        tf.reconcile(False)
        self.assertEqual(applied, [True])

    def test_shutdown_creation_rejected(self):
        # 停止処理なのにリソースを作成する計画なら、適用前に拒否することを確認します。
        tf, applied = self.exercise("create")
        with self.assertRaisesRegex(RuntimeError, "Shutdown must not create"): tf.reconcile(False)
        self.assertEqual(applied, [])

    def test_nat_eip_and_route_are_rejected(self):
        # 稼働時用の管理範囲に、許可されていないNAT・固定IP・通信経路の作成が入ると拒否します。
        for kind in ["aws_nat_gateway", "aws_eip", "aws_route"]:
            with self.subTest(kind=kind), self.assertRaises(RuntimeError):
                guard_plan({"resource_changes": [{"type": kind, "address": kind + ".unexpected", "change": {"actions": ["create"]}}]}, "runtime")

    def test_network_drift_blocks_start(self):
        # 公開IP・サブネット・通信許可設定が構成と食い違う場合、起動準備の確認でエラーにします。
        for key, value in [("assignPublicIp", "DISABLED"), ("subnets", ["private"]), ("securityGroups", ["wrong"])]:
            with self.subTest(key=key):
                aws = FakeAWS([]); aws.lb = True
                aws.s["networkConfiguration"]["awsvpcConfiguration"][key] = value
                c = Controller(aws, CONFIG, FakeTF(aws))
                with self.assertRaisesRegex(RuntimeError, "ECS network differs"): c.runtime_ready()


# このファイルを直接実行した場合も、unittestが上記のテストをまとめて実行します。
if __name__ == "__main__": unittest.main()
