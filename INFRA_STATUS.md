# インフラ移行の現在地

更新：2026年12月2日（日本時間）。対象：`chatapp`／AWS `204681964164`／東京。

**CloudFormationからの管理移管、RDS復元、永続・runtime基盤の構築、SSM登録、Pushを完了しました。実環境でのアプリ・停止再起動の検証中です。日次workflowはまだ無効です。**

## 完了・検証済み

| 対象 | 実施内容・検証結果 |
|---|---|
| S3 State | bootstrap・persistent・runtimeを別キーで管理。公開禁止、SSE-S3、versioning、HTTPS強制、State／bucket削除拒否、`use_lockfile=true`。Lock作成・解除確認済み |
| CloudFormation | ClusterはRetain、Serviceは削除・更新を拒否する一時IAM role＋RetainResourcesで管理解除。両stack DELETE_COMPLETE、元ECS実体を保持してTerraformへimport |
| 永続基盤 | 36 import・9作成・5更新・削除／置換0のplanを反映。VPC・Subnet・SG・ECS・ECR・RDS・TG・ACM・S3 Gateway等を管理。反映後plan変更なし |
| RDS | 復元用コピー`chat-app-db-restore-pg17`からPostgreSQL 17.12を復元。private、db.t4g.micro、Single-AZ、gp3 20 GB、削除保護あり |
| 原本snapshot | `chat-app-db-snapshot`（2026-05-28、17.6）は変更せず保持。これより後のデータが戻ったという意味ではない |
| DB接続・スキーマ | private FargateからTLS接続成功。DB `postgres`、users 8・rooms 6・messages 38・identities 2。未適用migrationなし。読み取りのみの検査、検証タスク終了・定義解除済み |
| runtime | ALB・HTTPS/HTTP Listener・NAT 1台・EIP・アプリ用default route・API Aliasを作成。blackholeを修復。HTTP 301／HTTPS到達確認 |
| Endpoint | S3 Gatewayを永続化。Interface Endpoint 0 |
| 機密情報 | DB master password、Rails/JWT署名鍵を新規生成。SSM Standard SecureString 4個へ登録。BFF共有トークンはVercel現用と一致を維持。task definitionは秘密値のARNだけを参照 |
| GitHub | `108fb76`、`f007d2f`をmainへPush。アプリfrontend/backend CI成功。ECR公開・release登録成功（`chatapp:1`）。Vercel deployment status success |
| Terraform CI | Linux checksumを公式配布物で追加。必要な参照権限2項目をplan/apply roleへ追加し、validate・plan成功。IAM修正planはpolicy 2更新のみ |

RDSは初回gp3変更後の`storage-optimization`です。AWSが接続可能とする状態で、実接続も成功しました。起動判定にこの状態を追加し、ALBのDB接続ヘルスチェックで最終確認します。停止可能かは別途検証します。

## 現在の稼働状態・未完了

- ECS起動とALBヘルスチェックを実行中です。Vercelの配信成功と、バックエンドを含む正常動作は区別します。
- 未検証：本番ログイン・CRUD・OAuth完了、実機での停止／再起動、ALBなしのデプロイ、停止後の課金対象残存確認。
- `INFRA_AUTOMATION_ENABLED=true`でアプリの公開処理を有効化していますが、**infra-schedule.yml自体はGitHub上で無効**です。初回検証後に有効化します。
- `INFRA_APPLY_ENABLED=false`。永続基盤のActions applyは本番Environmentのレビュー必須・自己承認禁止・main限定です。所有者本人が開始したapplyを本人だけで承認する運用はできません。日次runtime・アプリdeployはこのEnvironmentを使いません。
- 一時CloudFormation防護IAM roleは後片付け対象です。
- Git履歴清掃は未実施。旧Google Secretの失効、開発DB／TLS鍵の交換も残っています。詳細は下記。

## Stateと管理責任

S3 bucket：`chatapp-tfstate-204681964164-ap-northeast-1`。

| キー | 管理対象 |
|---|---|
| `bootstrap/terraform.tfstate` | State用S3、OIDC、CI用IAM。20 managed instances |
| `persistent/terraform.tfstate` | VPC、Subnet、SG、RDS、ECS、ECR、TG、ACM、S3 Gatewayなど |
| `runtime/terraform.tfstate` | ALB、Listener 2個、NAT、EIP、default route、API Alias。稼働時7 instances |

ECS希望数・task definition・ALB接続は運用処理に任せ、永続Terraformの`ignore_changes`で競合を防ぎます。日次routeを永続route tableのinline設定で上書きしません。日次処理は`destroy`ではなく、runtimeの`enabled=false`のplanを確認・反映します。

移行前Stateは`.infra-local/backups/`にGit除外・権限600で保持。移行時にlineage／serialが変わりましたが、それ以外の内容は一致しました。詳細・旧番号・復旧方針：[PHASE1_APPROVAL.md](terraform/PHASE1_APPROVAL.md)。旧planを再利用しないでください。

## 稼働予定と実行順序

- 月〜土06:00：RDS開始、runtime作成、依存関係とDB接続を待ち、ECS起動。
- 07:00〜19:00：API公開。Rails側でも時刻を判定。
- 19:00／日曜日：ECSタスクの実停止→ALB接続解除→runtime削除→RDS停止。EIPも解放。
- 20分間隔の再確認は現在時刻から判断し、遅延した朝のイベントで夜間起動しない。
- アプリdeployは希望数を変更せず、停止中は次回用releaseだけ保存。

GitHub実行遅延やAWSの起動・停止時間により、07:00の準備完了や19:00ちょうどの削除完了は保証できません。停止中もDB storage・snapshot・ECR・DNS・State等の費用は残ります。

## 機密情報・Git履歴

- 履歴のAWSキーは現存IAMキー2個と不一致、rootアクセスキー数も0。現在のアカウントのキー一覧に残存しないことを確認。最終利用履歴は権限不足で未確認。
- 旧Google Secret、開発DB password、開発TLS秘密鍵は履歴に残存。Google側の失効状態は未確認です。
- Vercel productionのOAuth／NextAuth／BFF値は調査した履歴と不一致。全経路での非漏えいを保証するものではありません。
- GitHub Secret名の一覧は`AWS_GITHUB_ACTIONS_ROLE_ARN`のみ。値の取得は行っていません。AWS認証はOIDCで成功。既存Codecov checkも成功。
- `db/.env.db`・`nginx/certs/key.pem`のGit追跡解除はPush済み。過去のblobは残ります。force pushは行っていません。
- 値はコード・plan・チャットに出さず、SSMとGit除外・権限600の入力を使用。作業終了時に一時秘密値ファイルを処分します。

詳細：[CREDENTIAL_ROTATION.md](terraform/CREDENTIAL_ROTATION.md)、[SECURITY.md](terraform/SECURITY.md)。

## テスト

| 範囲 | 確認結果 |
|---|---|
| Terraform | 3構成fmt／validate、runtime mock 4件成功。persistent反映後plan変更なし。GitHub validate／plan成功 |
| Python運用処理 | 32件成功。時間境界、依存関係、実タスク停止待ち、夜間deploy、部分失敗、秘密値の扱いなど |
| バックエンド | 135 examples成功。GitHub backend CI成功 |
| フロントエンド | 191 tests・TypeScript・lint・build成功。GitHub frontend CI成功 |
| ローカル本番構成 | Rails／Nginx＋一時DBでready 200、時間外API 503、nginx構文成功 |
| AWS実機 | private DB接続・TLS・データ件数・schema確認済み。アプリを含む残りの項目は検証中 |

ローカルの時刻差し替えテストは、実際の日曜・夜間の運用観測とは区別します。

## 料金と資料

既存の12月モデル：**日次稼働65.61 USD／月、同構成の常時稼働124.66 USD／月**（税抜概算）。サービス別内訳・単価・転送量等の前提は[COSTS.md](terraform/COSTS.md)。復元用snapshotの追加保管、移行検証中の稼働延長、転送量超過などは別途増えます。直近11月実績1.29 USDはアプリが停止していた別条件です。

- 概念・構文・設計理由：[LEARNING_GUIDE.md](terraform/LEARNING_GUIDE.md)
- 実行手順：[ROLLOUT.md](terraform/ROLLOUT.md)
- 管理移管の判断・証跡：[PHASE2_CLOUDFORMATION.md](terraform/PHASE2_CLOUDFORMATION.md)
- 検証項目：[VERIFICATION.md](terraform/VERIFICATION.md)

ユーザーの包括承認と管理解除の明示承認に基づき進めています。既存READMEのユーザー変更を保持し、`.DS_Store`・エディター設定・coverage・`README_2.md`等の無関係な差分はコミット対象から外しています。
