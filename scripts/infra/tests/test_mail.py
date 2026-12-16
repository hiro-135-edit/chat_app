from pathlib import Path
import sys
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from control import ACCOUNT, REGION, mail_readiness, publish, task_definition
from test_control import CONFIG

MAIL = {"enabled": True, "domain": "chatroomblog.com", "from_address": "noreply@chatroomblog.com",
        "public_url": "https://chatroomblog.com", "configuration_set": "chatapp-transactional"}
IMAGES = [f"{ACCOUNT}.dkr.ecr.{REGION}.amazonaws.com/{name}@sha256:" + "a" * 64 for name in ["rails-api", "nginx"]]


class MailTests(unittest.TestCase):
    def test_worker_shares_task_and_secrets_without_smtp_credentials(self):
        task = task_definition({**CONFIG, "mail": MAIL}, *IMAGES)
        containers = {c["name"]: c for c in task["containerDefinitions"]}
        app, worker, migration = (containers[n] for n in ["rails-api", "mail-worker", "db-migrate"])
        self.assertEqual((task["cpu"], task["memory"]), ("512", "1024"))
        self.assertEqual(worker["image"], app["image"])
        self.assertEqual(worker["secrets"], app["secrets"])
        self.assertEqual(worker["environment"], app["environment"])
        env = {v["name"]: v["value"] for v in worker["environment"]}
        self.assertEqual(env["MAIL_DELIVERY"], "ses_api")
        self.assertEqual(env["APP_PUBLIC_URL"], "https://chatroomblog.com")
        self.assertNotIn("EMAIL_TOKEN_SECRET", env)
        self.assertFalse(any("SMTP" in s["name"] for s in worker["secrets"]))
        self.assertIn("EMAIL_TOKEN_SECRET", {s["name"] for s in worker["secrets"]})
        self.assertEqual(worker["entryPoint"], ["bundle", "exec", "rails", "runner", "script/security_mail_worker.rb"])
        self.assertTrue(worker["essential"])
        self.assertEqual(worker["stopTimeout"], 60)
        self.assertIn("healthCheck", worker)
        self.assertEqual(migration["entryPoint"], ["bundle", "exec", "rails", "db:migrate"])
        self.assertFalse(migration["essential"])
        self.assertEqual(app["dependsOn"], [{"containerName": "db-migrate", "condition": "SUCCESS"}])
        self.assertEqual(worker["dependsOn"], [{"containerName": "rails-api", "condition": "HEALTHY"}])

    def test_disabled_mail_has_no_worker_or_missing_secret_reference(self):
        for config in [CONFIG, {**CONFIG, "mail": {**MAIL, "enabled": False}}]:
            task = task_definition(config, *IMAGES)
            self.assertNotIn("mail-worker", {c["name"] for c in task["containerDefinitions"]})
            self.assertNotIn("EMAIL_TOKEN_SECRET", {s["name"] for s in task["containerDefinitions"][0]["secrets"]})
            aws = Mock()
            self.assertEqual(mail_readiness(aws, config), {"enabled": False, "ready": False})
            aws.call.assert_not_called()

    def test_rejects_unexpected_mail_destination_configuration(self):
        for key in ["domain", "from_address", "public_url", "configuration_set"]:
            with self.subTest(key=key), self.assertRaises(ValueError):
                task_definition({**CONFIG, "mail": {**MAIL, key: "attacker.test"}}, *IMAGES)

    def responses(self):
        return {
            "get-account": {"ProductionAccessEnabled": True, "SendingEnabled": True},
            "get-email-identity": {"VerifiedForSendingStatus": True, "DkimAttributes": {"Status": "SUCCESS", "SigningEnabled": True},
                                   "MailFromAttributes": {"MailFromDomainStatus": "SUCCESS", "MailFromDomain": "bounce.chatroomblog.com"}, "ConfigurationSetName": MAIL["configuration_set"]},
            "get-configuration-set": {"SendingOptions": {"SendingEnabled": True}, "DeliveryOptions": {"TlsPolicy": "REQUIRE"},
                                      "SuppressionOptions": {"SuppressedReasons": ["BOUNCE", "COMPLAINT"]}},
            "describe-parameters": {"Parameters": [{"Type": "SecureString"}]},
        }

    def test_readiness_reads_only_metadata(self):
        aws = Mock()
        responses = self.responses()
        aws.call.side_effect = lambda _, op, *args: responses[op]
        self.assertTrue(mail_readiness(aws, {"mail": MAIL})["ready"])
        self.assertEqual({c.args[1] for c in aws.call.call_args_list}, set(responses))

    def test_sandbox_unverified_dns_and_missing_secret_block_release(self):
        for target, key, value in [("get-account", "ProductionAccessEnabled", False), ("get-account", "SendingEnabled", False),
                                    ("get-email-identity", "VerifiedForSendingStatus", False),
                                    ("get-email-identity", "DkimAttributes", {"Status": "PENDING"}),
                                    ("get-email-identity", "DkimAttributes", {"Status": "SUCCESS", "SigningEnabled": False}),
                                    ("get-email-identity", "MailFromAttributes", {"MailFromDomainStatus": "FAILED"}),
                                    ("get-email-identity", "ConfigurationSetName", "other"),
                                    ("get-configuration-set", "SendingOptions", {"SendingEnabled": False}),
                                    ("get-configuration-set", "DeliveryOptions", {"TlsPolicy": "OPTIONAL"}),
                                    ("get-configuration-set", "SuppressionOptions", {"SuppressedReasons": []}),
                                    ("describe-parameters", "Parameters", [])]:
            with self.subTest(key=key):
                responses = self.responses()
                responses[target][key] = value
                aws = Mock()
                aws.parameter.return_value = {"sequence": 0}
                aws.call.side_effect = lambda _, op, *args: responses[op]
                controller = Mock()
                with self.assertRaisesRegex(RuntimeError, "not ready"):
                    publish(aws, {**CONFIG, "mail": MAIL}, *IMAGES, "a" * 40, 1, controller)
                controller.update.assert_not_called()
                self.assertFalse(any(c.args[1] in ["register-task-definition", "put-parameter"] for c in aws.call.call_args_list))
