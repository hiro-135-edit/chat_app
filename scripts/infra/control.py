#!/usr/bin/env python3
"""AWS CLI orchestration. No writes without --execute. No third-party Python packages."""
import argparse
from datetime import datetime, time as daytime
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import time
from zoneinfo import ZoneInfo

ROOT = Path(__file__).resolve().parents[2]
JST = ZoneInfo("Asia/Tokyo")
ACCOUNT = "204681964164"
REGION = "ap-northeast-1"
CONFIG_PARAMETER = "/chatapp/infra/runtime-config"
RELEASE_PARAMETER = "/chatapp/infra/release"
# DNSを種類だけで許可すると、SESのDKIM/SPF/DMARCも削除できてしまいます。
# 毎日作成・削除してよいリソースのアドレスを明示します。
RUNTIME_RESOURCES = {
    "aws_lb.app[0]": "aws_lb",
    "aws_lb_listener.http[0]": "aws_lb_listener",
    "aws_lb_listener.https[0]": "aws_lb_listener",
    "aws_route53_record.api[0]": "aws_route53_record",
}
# Storage optimization permits queries; ALB /health/ready still verifies a real DB connection.
DB_SERVING_STATES = {"available", "storage-optimization"}


def phase(now=None):
    now = (now or datetime.now(JST)).astimezone(JST)
    if now.weekday() == 6 or not daytime(6) <= now.time().replace(tzinfo=None) < daytime(19):
        return "off"
    return "prepare" if now.hour < 7 else "open"


class OutsideWindow(RuntimeError):
    pass


def guard_plan(plan, scope):
    """A replacement includes delete, and is rejected for permanent resources."""
    for change in plan.get("resource_changes", []):
        if change.get("mode") == "data":
            continue
        actions = change["change"]["actions"]
        if scope == "runtime":
            if RUNTIME_RESOURCES.get(change["address"]) != change["type"]:
                raise RuntimeError("Unexpected runtime resource: " + change["address"])
        elif "delete" in actions:
            raise RuntimeError("Permanent delete/replacement rejected: " + change["address"])


class AWS:
    def __init__(self, execute=False):
        self.execute = execute

    def call(self, service, operation, payload=None):
        read = operation.startswith(("describe-", "list-", "get-", "batch-get-"))
        if not read and not self.execute:
            raise RuntimeError("AWS write requires --execute: " + operation)
        cmd = ["aws", service, operation, "--region", REGION, "--output", "json",
               "--no-cli-pager", "--cli-connect-timeout", "10", "--cli-read-timeout", "60"]
        # AWS CLI may open its input more than once; /dev/stdin is not reliable.
        # NamedTemporaryFile is mode 0600 and is deleted on success or failure.
        # Secret values never appear in argv, the repository, or exception text.
        with tempfile.NamedTemporaryFile(mode="w+", encoding="utf-8", prefix="chatapp-aws-", suffix=".json") as inputs:
            json.dump(payload or {}, inputs)
            inputs.flush()
            cmd += ["--cli-input-json", "file://" + inputs.name]
            result = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True,
                                    timeout=120, env={**os.environ, "AWS_MAX_ATTEMPTS": "3"})
        if result.returncode:
            # Do not include command arguments, responses, or secret values in errors.
            code = re.search(r"\((\w+)\) when calling", result.stderr)
            raise RuntimeError(f"AWS {service}:{operation} failed: {code.group(1) if code else 'see AWS permissions/connectivity'}")
        return json.loads(result.stdout or "{}")

    def parameter(self, name):
        return json.loads(self.call("ssm", "get-parameter", {"Name": name})["Parameter"]["Value"])


def load_config(aws):
    if aws.call("sts", "get-caller-identity")["Account"] != ACCOUNT:
        raise RuntimeError("Unexpected AWS account; refusing execution")
    config = aws.parameter(CONFIG_PARAMETER)
    if config["aws_account_id"] != ACCOUNT or config["region"] != REGION:
        raise RuntimeError("Unexpected configuration account/region")
    return config


class Terraform:
    def __init__(self, config, execute=False):
        self.config, self.execute = config, execute
        self.directory = ROOT / "terraform/runtime"

    def run(self, *args, capture=False):
        result = subprocess.run(["terraform", f"-chdir={self.directory}", *args],
                                text=True, capture_output=capture,
                                env={**os.environ, "TF_IN_AUTOMATION": "1", "CHECKPOINT_DISABLE": "1"})
        if result.returncode:
            raise RuntimeError("Terraform failed; inspect the plan/log and rerun reconcile")
        return result.stdout if capture else None

    def reconcile(self, enabled):
        if not self.execute:
            raise RuntimeError("Terraform apply requires --execute")
        bucket = os.environ.get("TF_STATE_BUCKET", f"chatapp-tfstate-{ACCOUNT}-{REGION}")
        self.run("init", "-input=false", f"-backend-config=bucket={bucket}",
                 "-backend-config=key=runtime/terraform.tfstate", f"-backend-config=region={REGION}",
                 "-backend-config=encrypt=true", "-backend-config=use_lockfile=true", "-lockfile=readonly")
        self.apply_plan(enabled)

    def apply_plan(self, enabled):
        # The plan contains only non-secret runtime metadata; do not upload it or commit it.
        with tempfile.TemporaryDirectory(prefix="chatapp-plan-") as folder:
            inputs = Path(folder) / "input.json"
            inputs.write_text(json.dumps({"config": self.config, "enabled": enabled}))
            inputs.chmod(0o600)
            plan = str(Path(folder) / "runtime.tfplan")
            self.run("plan", "-input=false", "-lock-timeout=120s", f"-var-file={inputs}", f"-out={plan}")
            planned = json.loads(self.run("show", "-json", plan, capture=True))
            guard_plan(planned, "runtime")
            if not enabled and any("create" in r["change"]["actions"] for r in planned.get("resource_changes", []) if r.get("mode") != "data"):
                raise RuntimeError("Shutdown must not create runtime resources")
            if enabled and phase() == "off":
                raise OutsideWindow("Time window closed after plan")
            self.run("apply", "-input=false", "-lock-timeout=120s", plan)


class Controller:
    def __init__(self, aws, config, terraform, clock=None, sleep=time.sleep):
        self.aws, self.c, self.tf = aws, config, terraform
        self.clock = clock or (lambda: datetime.now(JST))
        self.sleep = sleep

    def require_window(self):
        if phase(self.clock()) == "off":
            raise OutsideWindow("Outside Monday-Saturday 06:00-19:00 JST")

    def service(self):
        result = self.aws.call("ecs", "describe-services", {"cluster": self.c["cluster"], "services": [self.c["service"]]})
        if result.get("failures") or len(result.get("services", [])) != 1:
            raise RuntimeError("Expected ECS service is missing")
        service = result["services"][0]
        if service["status"] != "ACTIVE":
            raise RuntimeError("ECS service is not ACTIVE")
        return service

    def update(self, **kwargs):
        return self.aws.call("ecs", "update-service", {"cluster": self.c["cluster"], "service": self.c["service"], **kwargs})

    def db_status(self):
        items = self.aws.call("rds", "describe-db-instances", {"DBInstanceIdentifier": self.c["db_identifier"]})["DBInstances"]
        return items[0]["DBInstanceStatus"]

    def wait(self, check, description, opening=False, seconds=3300):
        end = time.monotonic() + seconds
        while True:
            if opening:
                self.require_window()
            if check():
                return
            if time.monotonic() >= end:
                raise RuntimeError("Timed out waiting for " + description)
            self.sleep(15)

    def release(self):
        release = self.aws.parameter(RELEASE_PARAMETER)
        arn = release["task_definition_arn"]
        if not re.fullmatch(rf"arn:aws:ecs:{REGION}:{ACCOUNT}:task-definition/chatapp:\d+", arn):
            raise RuntimeError("Unexpected release task definition")
        return arn

    def runtime_ready(self):
        tg = self.aws.call("elbv2", "describe-target-groups", {"TargetGroupArns": [self.c["target_group_arn"]]})["TargetGroups"][0]
        arns = tg.get("LoadBalancerArns", [])
        if len(arns) != 1:
            return False
        lbs = self.aws.call("elbv2", "describe-load-balancers", {"LoadBalancerArns": arns})["LoadBalancers"]
        if not lbs or any(lb["State"]["Code"] != "active" for lb in lbs):
            return False
        network = self.service().get("networkConfiguration", {}).get("awsvpcConfiguration", {})
        if (network.get("assignPublicIp") != "ENABLED" or
                set(network.get("subnets", [])) != set(self.c["ecs_subnet_ids"]) or
                set(network.get("securityGroups", [])) != {self.c["ecs_sg_id"]}):
            raise RuntimeError("ECS network differs from the persistent public-subnet configuration")
        tables = self.aws.call("ec2", "describe-route-tables", {
            "RouteTableIds": [self.c["public_route_table_id"]]
        })["RouteTables"]
        return any(route.get("DestinationCidrBlock") == "0.0.0.0/0" and
                   route.get("GatewayId") == self.c["internet_gateway_id"] and route.get("State") == "active"
                   for table in tables for route in table["Routes"])

    def healthy(self, release):
        service = self.service()
        if service["taskDefinition"] != release:
            return False  # A circuit-breaker rollback must not be mistaken for success.
        if service["runningCount"] < 1 or service["pendingCount"] != 0:
            return False
        deployments = service.get("deployments", [])
        if len(deployments) != 1 or deployments[0].get("rolloutState") != "COMPLETED":
            return False
        targets = self.aws.call("elbv2", "describe-target-health", {"TargetGroupArn": self.c["target_group_arn"]})["TargetHealthDescriptions"]
        return bool(targets) and all(t["TargetHealth"]["State"] == "healthy" for t in targets)

    def start(self):
        self.require_window()
        release = self.release()  # Fail before creating paid resources if no approved release exists.
        self.service()
        state = self.db_status()
        if state == "stopped":
            self.aws.call("rds", "start-db-instance", {"DBInstanceIdentifier": self.c["db_identifier"]})
        elif state not in DB_SERVING_STATES | {"starting", "backing-up", "modifying"}:
            raise RuntimeError("RDS cannot start from state: " + state)
        self.tf.reconcile(True)
        self.wait(self.runtime_ready, "ALB active and public subnet Internet Gateway route", opening=True)
        self.wait(lambda: self.db_status() in DB_SERVING_STATES, "RDS ready for connections", opening=True)
        self.require_window()
        service = self.service()
        attachment = [{"targetGroupArn": self.c["target_group_arn"], "containerName": "nginx", "containerPort": 80}]
        if service.get("loadBalancers", []) != attachment or service["taskDefinition"] != release:
            self.require_window()
            self.update(loadBalancers=attachment, taskDefinition=release, healthCheckGracePeriodSeconds=60)
        self.require_window()
        if self.service()["desiredCount"] != 1:
            self.update(desiredCount=1)
        self.wait(lambda: self.healthy(release), "ECS, Rails and DB health", opening=True)
        self.require_window()

    def drain(self):
        known = set()
        def discover_tasks():
            # Desired STOPPED may still have lastStatus=DEACTIVATING/STOPPING.
            # Include these so a late task is not missed between scale-down calls.
            for status in ("RUNNING", "STOPPED"):
                known.update(self.aws.call("ecs", "list-tasks", {
                    "cluster": self.c["cluster"], "serviceName": self.c["service"], "desiredStatus": status
                })["taskArns"])

        def stopped():
            service = self.service()
            discover_tasks()
            tasks = sorted(known)
            for offset in range(0, len(tasks), 100):
                batch = tasks[offset:offset + 100]
                result = self.aws.call("ecs", "describe-tasks", {"cluster": self.c["cluster"], "tasks": batch})
                if result.get("failures") or len(result["tasks"]) != len(batch):
                    raise RuntimeError("Could not verify ECS task shutdown")
                if any(t["lastStatus"] != "STOPPED" for t in result["tasks"]):
                    return False
            return service["desiredCount"] == service["runningCount"] == service["pendingCount"] == 0
        # Capture running tasks before desiredCount changes, including draining ones.
        discover_tasks()
        if self.service()["desiredCount"] != 0:
            self.update(desiredCount=0)
        self.wait(stopped, "all ECS tasks STOPPED", seconds=1200)
        if self.service().get("loadBalancers"):
            self.update(desiredCount=0, loadBalancers=[], healthCheckGracePeriodSeconds=0)
        self.wait(lambda: not self.service().get("loadBalancers") and self.service()["desiredCount"] == 0,
                  "load balancer detached", seconds=300)

    def stop_db(self):
        self.wait(lambda: self.db_status() in {"available", "stopped", "stopping"}, "RDS stoppable")
        if self.db_status() == "available":
            self.aws.call("rds", "stop-db-instance", {"DBInstanceIdentifier": self.c["db_identifier"]})
        self.wait(lambda: self.db_status() == "stopped", "RDS stopped")

    def assert_runtime_removed(self):
        groups = self.aws.call("elbv2", "describe-target-groups", {"TargetGroupArns": [self.c["target_group_arn"]]})["TargetGroups"]
        interfaces = self.aws.call("ec2", "describe-network-interfaces", {"Filters": [
            {"Name": "vpc-id", "Values": [self.c["vpc_id"]]},
            {"Name": "group-id", "Values": [self.c["ecs_sg_id"]]}
        ]})["NetworkInterfaces"]
        if (any(g.get("LoadBalancerArns") for g in groups) or
                any(i.get("Association", {}).get("PublicIp") for i in interfaces)):
            raise RuntimeError("Runtime ALB attachment or ECS public IPv4 remains; inspect before cleanup")

    def stop(self):
        self.drain()  # Wait for actual task shutdown and detach before removing the ALB.
        errors = []
        try:
            self.tf.reconcile(False)
            self.assert_runtime_removed()
        except Exception as exc:
            errors.append(str(exc))
        try:
            self.stop_db()  # Still stop the DB if an independent ALB delete failed.
        except Exception as exc:
            errors.append(str(exc))
        if errors:
            raise RuntimeError("; ".join(errors))

    def reconcile(self):
        if phase(self.clock()) == "off":
            self.stop()
        else:
            try:
                self.start()
            except Exception:
                # Remove partially created resources; preserve the original exception.
                try:
                    self.stop()
                except Exception as cleanup:
                    print("Cleanup incomplete; rerun reconcile: " + str(cleanup))
                raise


def task_definition(config, rails, nginx):
    for name, image in [("rails-api", rails), ("nginx", nginx)]:
        if not re.fullmatch(rf"{ACCOUNT}\.dkr\.ecr\.{REGION}\.amazonaws\.com/{name}@sha256:[0-9a-f]{{64}}", image):
            raise ValueError("An immutable project ECR digest is required")
    def logs():
        return {"logDriver": "awslogs", "options": {"awslogs-group": config["log_group"], "awslogs-region": REGION, "awslogs-stream-prefix": "ecs"}}
    environment = {"RAILS_ENV": "production", "PORT": "8000", "ENFORCE_BUSINESS_HOURS": "true", "RUN_DB_MIGRATE": "false"}
    secret_names = ["DATABASE_URL", "SECRET_KEY_BASE", "BFF_SHARED_TOKEN", "DEVISE_JWT_SECRET_KEY"]
    mail = config.get("mail", {})
    if mail.get("enabled"):
        if (mail.get("domain") != "chatroomblog.com" or mail.get("from_address") != "noreply@chatroomblog.com" or
                mail.get("public_url") != "https://chatroomblog.com" or mail.get("configuration_set") != "chatapp-transactional"):
            raise ValueError("Unexpected production mail configuration")
        environment.update({"MAIL_DELIVERY": "ses_api", "AWS_REGION": REGION,
                            "APP_PUBLIC_URL": mail["public_url"], "MAIL_FROM": "ツナガル <" + mail["from_address"] + ">",
                            "SES_CONFIGURATION_SET": mail["configuration_set"]})
        secret_names.append("EMAIL_TOKEN_SECRET")
    task = {
        "family": "chatapp", "networkMode": "awsvpc", "requiresCompatibilities": ["FARGATE"],
        "cpu": "512", "memory": "1024", "executionRoleArn": config["execution_role_arn"], "taskRoleArn": config["task_role_arn"],
        "runtimePlatform": {"cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX"},
        "containerDefinitions": [
            {"name": "rails-api", "image": rails, "essential": True, "portMappings": [{"containerPort": 8000}],
             "environment": [{"name": k, "value": v} for k, v in environment.items()],
             "secrets": [{"name": k, "valueFrom": f"arn:aws:ssm:{REGION}:{ACCOUNT}:parameter/chatapp/secrets/{k}"} for k in secret_names],
             "dependsOn": [{"containerName": "db-migrate", "condition": "SUCCESS"}],
             "healthCheck": {"command": ["CMD", "ruby", "-rnet/http", "-e", "exit(Net::HTTP.get_response(URI('http://127.0.0.1:8000/health/ready')).code == '200' ? 0 : 1)"],
                             "interval": 15, "timeout": 5, "retries": 3, "startPeriod": 60},
             "logConfiguration": logs()},
            {"name": "nginx", "image": nginx, "essential": True, "portMappings": [{"containerPort": 80}],
             "dependsOn": [{"containerName": "rails-api", "condition": "HEALTHY"}], "logConfiguration": logs()}
        ]
    }
    app = task["containerDefinitions"][0]
    task["containerDefinitions"].append({
        "name": "db-migrate", "image": rails, "essential": False,
        "entryPoint": ["bundle", "exec", "rails", "db:migrate"], "command": [],
        "environment": app["environment"], "secrets": app["secrets"], "logConfiguration": logs()
    })
    if mail.get("enabled"):
        worker = mail.get("worker")
        # 有効化にはTerraformから渡された設定が必要です。旧設定での無言の起動を防ぎます。
        if (not isinstance(worker, dict) or
                set(worker) != {"name", "essential", "entryPoint", "command", "stopTimeout", "dependsOn", "healthCheck"} or
                worker.get("name") != "mail-worker" or worker.get("essential") is not True or
                worker.get("dependsOn") != [{"containerName": "rails-api", "condition": "HEALTHY"}]):
            raise ValueError("Missing or invalid Terraform mail worker configuration")
        task["containerDefinitions"].append({
            **worker, "image": rails,
            "environment": app["environment"], "secrets": app["secrets"],
            "logConfiguration": logs()
        })
    return task


def mail_readiness(aws, config):
    """No secret values or outbound email. Fail deployment before changing a release."""
    mail = config.get("mail", {})
    if not mail.get("enabled"):
        return {"enabled": False, "ready": False}
    account = aws.call("sesv2", "get-account")
    identity = aws.call("sesv2", "get-email-identity", {"EmailIdentity": mail["domain"]})
    settings = aws.call("sesv2", "get-configuration-set", {"ConfigurationSetName": mail["configuration_set"]})
    parameters = aws.call("ssm", "describe-parameters", {"ParameterFilters": [
        {"Key": "Name", "Option": "Equals", "Values": ["/chatapp/secrets/EMAIL_TOKEN_SECRET"]}
    ]})["Parameters"]
    checks = {
        "production_access": account.get("ProductionAccessEnabled") is True,
        "sending_enabled": account.get("SendingEnabled") is True,
        "domain_verified": identity.get("VerifiedForSendingStatus") is True,
        "dkim_verified": identity.get("DkimAttributes", {}).get("Status") == "SUCCESS" and identity.get("DkimAttributes", {}).get("SigningEnabled") is True,
        "mail_from_verified": identity.get("MailFromAttributes", {}).get("MailFromDomainStatus") == "SUCCESS" and
                              identity.get("MailFromAttributes", {}).get("MailFromDomain") == "bounce." + mail["domain"],
        "configuration_set": identity.get("ConfigurationSetName") == mail["configuration_set"],
        "configuration_sending_enabled": settings.get("SendingOptions", {}).get("SendingEnabled", True) is True,
        "delivery_tls_required": settings.get("DeliveryOptions", {}).get("TlsPolicy") == "REQUIRE",
        "suppression_enabled": set(settings.get("SuppressionOptions", {}).get("SuppressedReasons", [])) == {"BOUNCE", "COMPLAINT"},
        "token_secret_present": len(parameters) == 1 and parameters[0].get("Type") == "SecureString",
    }
    return {"enabled": True, "ready": all(checks.values()), "checks": checks}


def publish(aws, config, rails, nginx, commit, sequence, controller):
    if not re.fullmatch(r"[0-9a-f]{40}", commit) or sequence < 1:
        raise ValueError("Invalid commit or workflow sequence")
    try:
        previous = aws.parameter(RELEASE_PARAMETER)
    except RuntimeError as exc:
        if "ParameterNotFound" not in str(exc):
            raise
        previous = {}
    if previous.get("sequence", 0) >= sequence:
        print("This release is already published or superseded")
        return
    readiness = mail_readiness(aws, config)
    if readiness["enabled"] and not readiness["ready"]:
        failed = [name for name, passed in readiness["checks"].items() if not passed]
        raise RuntimeError("Production mail is not ready: " + ", ".join(failed))
    registered = aws.call("ecs", "register-task-definition", task_definition(config, rails, nginx))
    arn = registered["taskDefinition"]["taskDefinitionArn"]
    aws.call("ssm", "put-parameter", {"Name": RELEASE_PARAMETER, "Type": "String", "Overwrite": True,
                                       "Value": json.dumps({"task_definition_arn": arn, "commit": commit, "sequence": sequence})})
    # CI NEVER changes desiredCount, even if stopped during opening hours.
    if phase(controller.clock()) != "open":
        print("Release saved for next startup; outside serving hours")
        return
    service = controller.service()
    if service["desiredCount"] == 0 or not service.get("loadBalancers"):
        print("Release saved for next startup; service stopped/detached")
        return
    if controller.db_status() not in DB_SERVING_STATES or not controller.runtime_ready():
        raise RuntimeError("Release saved; deployment deferred because dependencies are unavailable")
    if phase(controller.clock()) != "open":
        return
    controller.update(taskDefinition=arn)
    controller.wait(lambda: controller.healthy(arn), "new release healthy", opening=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("command", choices=["status", "reconcile", "stop", "publish"])
    p.add_argument("--execute", action="store_true")
    p.add_argument("--rails")
    p.add_argument("--nginx")
    p.add_argument("--commit")
    p.add_argument("--sequence", type=int)
    args = p.parse_args()
    aws = AWS(execute=args.execute)
    config = load_config(aws)
    controller = Controller(aws, config, Terraform(config, args.execute))
    if not args.execute or args.command == "status":
        s = controller.service()
        print(json.dumps({"phase": phase(), "desired": s["desiredCount"], "running": s["runningCount"],
                          "attached": bool(s.get("loadBalancers")), "rds": controller.db_status(), "writes": False}))
    elif args.command == "reconcile":
        controller.reconcile()
    elif args.command == "stop":
        controller.stop()
    else:
        publish(aws, config, args.rails, args.nginx, args.commit, args.sequence, controller)


if __name__ == "__main__":
    main()
