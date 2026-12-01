"""Verify that credential seeding fails closed before any AWS mutation."""
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import seed_secrets


class SeedSecretsTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "input.json"
        self.values = {name: "test-only-signing-value-" * 2 for name in seed_secrets.NAMES}
        self.values["DATABASE_URL"] = "postgres://test:test-only-password@restored.example.test/chatapp"
        self.path.write_text(json.dumps(self.values))
        self.path.chmod(0o600)
        self.aws = Mock()
        self.aws.call.side_effect = self.parameter_missing
        self.constructor = self.enterContext(patch.object(seed_secrets, "AWS", return_value=self.aws))
        self.enterContext(patch.object(seed_secrets, "load_config", return_value={"db_address": "restored.example.test"}))
        self.output = io.StringIO()

    @staticmethod
    def parameter_missing(service, operation, payload):
        if operation == "get-parameter":
            raise RuntimeError("AWS ssm:get-parameter failed: ParameterNotFound")
        return {}

    def invoke(self, *args):
        with patch.object(sys, "argv", ["seed_secrets.py", *args]), redirect_stdout(self.output):
            seed_secrets.main()

    def execute(self):
        self.invoke("--execute", "--input-file", str(self.path))

    def assert_no_writes(self):
        self.assertFalse(any(call.args[1] == "put-parameter" for call in self.aws.call.call_args_list))

    def test_preview_never_initializes_aws(self):
        self.invoke()
        self.constructor.assert_not_called()

    def test_public_file_and_symlink_are_rejected_without_aws(self):
        self.path.chmod(0o644)
        with self.assertRaises(SystemExit):
            self.execute()
        self.path.chmod(0o600)
        link = self.path.with_name("link.json")
        link.symlink_to(self.path)
        with self.assertRaises(SystemExit):
            self.invoke("--execute", "--input-file", str(link))
        self.constructor.assert_not_called()

    def test_missing_or_short_jwt_key_is_rejected_before_aws(self):
        for value in (None, "short-test-key"):
            with self.subTest(value=value):
                values = dict(self.values)
                if value is None:
                    del values["DEVISE_JWT_SECRET_KEY"]
                else:
                    values["DEVISE_JWT_SECRET_KEY"] = value
                self.path.write_text(json.dumps(values))
                with self.assertRaises(SystemExit):
                    self.execute()
        self.constructor.assert_not_called()

    def test_wrong_database_destination_causes_no_writes(self):
        self.values["DATABASE_URL"] = "postgres://test:test-only-password@old.example.test/chatapp"
        self.path.write_text(json.dumps(self.values))
        with self.assertRaises(SystemExit):
            self.execute()
        self.assert_no_writes()

    def test_existing_last_parameter_blocks_all_writes(self):
        last = sorted(seed_secrets.NAMES)[-1]

        def read(service, operation, payload):
            if payload["Name"].endswith("/" + last):
                return {"Parameter": {"Name": payload["Name"]}}
            return self.parameter_missing(service, operation, payload)

        self.aws.call.side_effect = read
        with self.assertRaises(SystemExit):
            self.execute()
        self.assert_no_writes()

    def test_access_denied_is_not_treated_as_missing(self):
        self.aws.call.side_effect = RuntimeError("AWS ssm:get-parameter failed: AccessDeniedException")
        with self.assertRaises(RuntimeError):
            self.execute()
        self.assert_no_writes()

    def test_success_checks_all_destinations_then_writes_encrypted_without_overwrite(self):
        self.execute()
        calls = self.aws.call.call_args_list
        self.assertEqual([c.args[1] for c in calls], ["get-parameter"] * 4 + ["put-parameter"] * 4)
        for call in calls[:4]:
            self.assertFalse(call.args[2]["WithDecryption"])
        for call in calls[4:]:
            payload = call.args[2]
            self.assertEqual(payload["Type"], "SecureString")
            self.assertEqual(payload["Tier"], "Standard")
            self.assertFalse(payload["Overwrite"])
        for value in self.values.values():
            self.assertNotIn(value, self.output.getvalue())

    def test_partial_failure_stops_and_retry_does_not_overwrite(self):
        stored = set()

        def partial(service, operation, payload):
            if operation == "get-parameter":
                if payload["Name"] in stored:
                    return {"Parameter": {"Name": payload["Name"]}}
                return self.parameter_missing(service, operation, payload)
            if stored:
                raise RuntimeError("AWS ssm:put-parameter failed: AccessDeniedException")
            stored.add(payload["Name"])
            return {}

        self.aws.call.side_effect = partial
        with self.assertRaises(RuntimeError):
            self.execute()
        self.assertEqual(len(stored), 1)
        self.aws.call.reset_mock()
        with self.assertRaises(SystemExit):
            self.execute()
        self.assert_no_writes()


if __name__ == "__main__":
    unittest.main()
