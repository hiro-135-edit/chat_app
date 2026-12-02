# 機密情報の現用確認と交換計画

2026-12-02。**RDS master passwordとRails／JWT鍵を交換し、SSM 4項目を登録しました。開発DB passwordとTLS鍵も交換済みです。旧Google Secretの失効確認はユーザー指示でスキップ、Git履歴清掃は未実施です。** 値・秘密値のハッシュはこの文書に掲載していません。照合対象はローカルで参照可能なGit履歴、プロジェクト内の環境ファイル、保持中のECSタスク定義、Vercel productionです。

| 対象 | 確認できたこと | 残る確認・対応 |
|---|---|---|
| 履歴のAWSキー1個 | account `204681964164`のキー。全IAMユーザーの現存キー2個に一致なし。追加確認でrootのアクセスキー数も0 | 現在のアカウントのキー一覧に残存しないことを確認。最終利用履歴はAccessDeniedのため未確認。新たな失効操作は行っていない |
| Google OAuth Secret | `backend/.env.production`に履歴と同じ値が残存。Vercel productionとfrontendの現在値は履歴と不一致 | Google管理画面で旧Secretの状態を確認。現在のNextAuthはfrontend側のGoogle/X設定を参照。旧backendファイルが参照されないことも確認して整理 |
| X/Twitter・NextAuth・BFFの秘密値 | Vercel productionに設定あり。調査した履歴の値とは不一致 | Google/Xの認証画面へのredirectは確認。本人のOAuthログイン完了はユーザー指示でスキップ。履歴不一致は全経路での非漏えいを保証しない |
| ローカルDBパスワード | `db/.env.db`の値がGit履歴と一致 | 開発DB内のroleと環境ファイルを対で変更済み。別コンテナから新password成功・履歴の旧password拒否を確認。データvolumeは保持 |
| RDS用DBパスワード | 保持中`nginx-task:16`のDATABASE_URL内の値は履歴と不一致 | 復元後にランダムな新master passwordへ変更し、SSMへ登録。private FargateからTLS接続成功。旧DB passwordは現在のDBでは無効 |
| Rails SECRET_KEY_BASE | 保持中タスク定義の値は履歴と不一致 | 新規生成してSSMへ登録。新task definitionはARN参照。旧署名で作られたRails側のデータは再認証が必要になる場合あり |
| JWT署名鍵 | 本番でも未設定時に既知のテスト値を使うコードを検出。保持中タスク定義に専用変数なし | 本番は32文字以上の鍵を必須化し、ランダムな新JWT鍵をSSM登録。新ECRイメージ・SSM参照のchatapp:1を公開済み |
| 開発用TLS秘密鍵 | 現在の`nginx/certs/key.pem`が履歴の鍵と一致 | mkcertで証明書と鍵を再発行・配置済み。公開鍵が変わったことを確認。本番ACMとは別 |
| GitHub Secrets | workflowから必要名を確認。AWSはOIDC、既存CIはCODECOV_TOKENを参照 | GitHub CLIでSecret名一覧を確認。AWS_GITHUB_ACTIONS_ROLE_ARNのみ。OIDC認証、既存CI・Codecov check成功。保存済みSecretの平文は取得しない |

Vercel productionの`BACKEND_API_URL=https://api.chatroomblog.com`、`NEXTAUTH_URL=https://chatroomblog.com`を確認しました。Vercelと保持中ECSタスク定義のBFF_SHARED_TOKENも一致しました。DB復元・TLS接続まで成功。Vercelからの実ログイン・CRUDは別途検証中です。

照合用に取得したVercel環境変数は権限600の一時ファイルで処理し、照合後に削除しました。値をチャット・ログ・Gitへ出していません。認証応答本文とリダイレクト先を出力するNextAuthのデバッグログもローカルコードから除去しました。

## 保存先の役割

- AWSアプリの秘密値：SSM Standard SecureStringの`/chatapp/secrets/`配下へ保存。`DATABASE_URL`、`SECRET_KEY_BASE`、`BFF_SHARED_TOKEN`、`DEVISE_JWT_SECRET_KEY`の4個。値をTerraformへ渡さず、タスク定義にはARNだけを設定する。
- Vercel：Google/XのOAuth設定、NextAuthの署名鍵、BFF共有トークンをproductionの環境変数へ設定する。Preview/Developmentへの展開範囲も確認し、`NEXT_PUBLIC_`を付けない。
- GitHub：AWSアクセスキーを保存せずOIDCを利用。CODECOV_TOKEN等、CIが必要なものだけSecretsへ保存する。
- 開発環境：Git除外されたローカル環境ファイル・秘密鍵。Stateと秘密値の入力ファイルもGitへ登録しない。

## 交換の順序と残る対応

1. AWSキーの所有者を管理者権限で確認する。現在のCLI認証を巻き込まない切替先（OIDCまたは既存の管理者セッション）を検証し、対象キーを特定した失効計画を提示する。所有者未確認のキーを削除しない。
2. Google/X管理画面で旧Secretの有効状態を確認する。新旧併存が可能なら、新Secretを作成 → Vercel設定更新 → 承認したproduction再デプロイ → OAuthログイン確認 → 旧Secret失効の順に進める。再生成時に即時無効化される方式なら、先に停止時間を合意する。
3. DB復元後、アプリ用ユーザーとmaster userが同じかを確認する。master passwordはRDS API、別のアプリ用ユーザーはプライベート接続経由のPostgreSQL操作で変更する。接続成功後にSSMのDATABASE_URLを新しい値にし、ECSへ反映する。
4. Rails/JWT/NextAuthの鍵を交換する場合、既存セッション失効・再ログインの影響を提示する。BFFトークンはVercelとECSで同じ値へ切り替え、片側だけ更新した状態を運用しない。
5. 開発DBのパスワードと開発用TLS鍵を交換し、ローカルの接続を確認する。
6. 現行配信が新しい値を参照すると確認してから旧値を失効・旧タスク定義の扱いを整理する。その後、必要なら別cloneでGit履歴清掃案を作り、force pushの承認を得る。

一つの操作で複数サービスのSecretを同時に切り替えることはできません。どのサービスまで更新できたかを名前とversionだけで記録し、失敗時は不一致の状態でECSを起動しません。漏えいした旧値へ安易に戻さず、更新を完了できるまで停止を維持します。

## 実行コマンドの形（DB変更・SSM初回登録は実施済み）

値を引数に直接書かず、権限600の入力ファイルや標準入力を使用します。以下は形式の説明です。SSM初回登録を再実行して既存値を上書きしないでください。

```bash
# AWSキー：所有者と対象キーを確定してから。IDは秘密値と別だが文書へ転記しない
aws iam update-access-key --cli-input-json file://.infra-local/rotation/disable-old-key.json

# RDS master password：DB復元・ユーザー確認後だけ
aws rds modify-db-instance --region ap-northeast-1 \
  --cli-input-json file://.infra-local/rotation/db-password-change.json

# 初回SSM登録：4値を安全に準備・DB接続を検証した後だけ
python3 scripts/infra/seed_secrets.py --execute \
  --input-file .infra-local/rotation/app-secrets.json
```

`seed_secrets.py`は旧タスク定義から値を無条件コピーする方式を廃止しました。承認済みの4値を受け取り、入力ファイル権限と復元DBの宛先を確認して、未作成のパラメーターだけを登録します。既存値の上書きは拒否します。部分成功時は作成済みの名前を調査し、残りの登録・取り消しを別途決めます。入力ファイルは作業完了時に安全に処分し、ログ・plan・Stateへ混ぜません。

参考：[GitHub Secrets API](https://docs.github.com/en/rest/actions/secrets)、[Vercel環境変数](https://vercel.com/docs/cli/env)。履歴調査の範囲・未検査部分は[SECURITY.md](SECURITY.md)を参照してください。
