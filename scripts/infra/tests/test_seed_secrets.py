"""Verify that credential seeding fails closed before any AWS mutation."""
# 秘密情報の初回登録処理が、不正な入力や既存設定を検出したら書き込み前に停止するかを確認します。
# AWS操作はモック（本物の代用品）に置き換え、実際の認証情報は使いません。
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

# 1つ上のディレクトリにある、検証対象の seed_secrets.py を読み込めるようにします。
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import seed_secrets


class SeedSecretsTests(unittest.TestCase):
    # 各テスト用に一時フォルダーと疑似入力を用意し、終了後の削除も登録します。
    # 入力ファイルは0600（所有者だけが読み書きできる権限）で作り、有効な状態から始めます。
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.path = Path(self.temp.name) / "input.json"
        self.values = {name: "test-only-signing-value-" * 2 for name in seed_secrets.NAMES}
        self.values["DATABASE_URL"] = "postgres://test:test-only-password@restored.example.test/chatapp"
        self.path.write_text(json.dumps(self.values))
        self.path.chmod(0o600)
        # AWSへの接続と設定取得を差し替え、初期状態では登録先が存在しない応答を返します。
        self.aws = Mock()
        self.aws.call.side_effect = self.parameter_missing
        self.constructor = self.enterContext(patch.object(seed_secrets, "AWS", return_value=self.aws))
        self.enterContext(patch.object(seed_secrets, "load_config", return_value={"db_address": "restored.example.test"}))
        self.output = io.StringIO()

    @staticmethod
    # 登録先が未作成の場合のAWSエラーを再現する、モック用の応答関数です。
    def parameter_missing(service, operation, payload):
        if operation == "get-parameter":
            raise RuntimeError("AWS ssm:get-parameter failed: ParameterNotFound")
        return {}

    # コマンドライン引数と出力先を差し替えて main を実行し、秘密値が出力されないか後で調べます。
    def invoke(self, *args):
        with patch.object(sys, "argv", ["seed_secrets.py", *args]), redirect_stdout(self.output):
            seed_secrets.main()

    # 実行フラグと入力ファイルを渡す共通の呼び出しです。実際のAWS処理は差し替え済みです。
    def execute(self):
        self.invoke("--execute", "--input-file", str(self.path))

    # AWSの呼び出し履歴に put-parameter（値の登録）がないことを確認します。
    def assert_no_writes(self):
        self.assertFalse(any(call.args[1] == "put-parameter" for call in self.aws.call.call_args_list))

    # 実行フラグなしの確認モードでは、AWS用オブジェクトすら作らないことを確認します。
    def test_preview_never_initializes_aws(self):
        self.invoke()
        self.constructor.assert_not_called()

    # 他ユーザーも読めるファイルや別ファイルへのリンクは、AWSの処理を始める前に拒否します。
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

    # JWT用の署名鍵が未指定または短すぎる場合は、AWSの処理を始める前に拒否します。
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

    # DB接続先が現在の構成と一致しなければ、秘密情報を登録しないことを確認します。
    def test_wrong_database_destination_causes_no_writes(self):
        self.values["DATABASE_URL"] = "postgres://test:test-only-password@old.example.test/chatapp"
        self.path.write_text(json.dumps(self.values))
        with self.assertRaises(SystemExit):
            self.execute()
        self.assert_no_writes()

    # 最後に確認する項目だけが既に存在する場合も、どの項目にも書き込まないことを確認します。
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

    # 読み取り権限不足を「未登録」と誤解せず、例外を返して書き込みを行わないことを確認します。
    def test_access_denied_is_not_treated_as_missing(self):
        self.aws.call.side_effect = RuntimeError("AWS ssm:get-parameter failed: AccessDeniedException")
        with self.assertRaises(RuntimeError):
            self.execute()
        self.assert_no_writes()

    # 全4項目の存在確認を終えてから、暗号化・上書き禁止で登録する順序を確認します。
    # 登録値が標準出力へ出ていないことも確認します。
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

    # 1件の登録後に失敗する状況を作り、再実行では既存値を検出して上書きしないことを確認します。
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


# このファイルを直接実行した場合は、unittestが test_ で始まる各メソッドを実行します。
if __name__ == "__main__":
    unittest.main()
