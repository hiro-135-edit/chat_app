# インフラ移行の現在地

更新：2026年12月2日21時台（日本時間）。対象：`chatapp`／AWS `204681964164`／東京。

**CloudFormationからの管理移管、RDS復元、永続・runtime基盤の構築、SSM登録、Pushを完了しました。本番ログイン・CRUD、Actionsからの再起動を検証済みです。現在は営業時間外のため停止中。EIP削除の問題を修正し、定期運用を有効化しました。次回は12月3日06:00準備開始・07:00 API公開の予定です。**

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
| GitHub | 実装の最新版`617e1eb`までmainへPush。アプリCI（run 46880357117）とECR公開／夜間release登録（run 46880357111）が成功。Vercelとの実通信も検証済み |
| Terraform CI | Linux checksumと必要な参照権限を修正。最新版のvalidate／plan成功（run 46880476263）。bootstrap・persistent・停止中runtimeのplanは変更なし |

RDSは初回gp3最適化を完了し、現在は`stopped`です。最適化中の`storage-optimization`でも接続を検証しました。AWSが接続可能とする状態で、実接続も成功しました。起動判定にこの状態を追加し、ALBのDB接続ヘルスチェックで最終確認します。available状態からの停止・再起動も実機で確認済みです。

## 現在の稼働状態・未完了

- 稼働中の検証では、ECS 1タスク・ALB healthy・HTTPS ready=200を確認。Vercel経由の新規登録、メール／passwordログイン、ルーム作成／参照／削除、メッセージ作成／参照／更新／削除が成功。検証用ユーザーを含め作成したデータは削除済みです。
- runtime 7資源の削除と、ALB・NAT・EIP・default route残存なしを確認。ECSサービスはACTIVEのまま0タスク、ALB接続なし。S3 Gatewayはavailableで保持。RDSもstoppedまで確認して停止検証を完了。Actions run `46826405614`の再試行で再起動成功。新ALB・NAT・EIPと新ALBへのAliasを確認し、HTTPS ready=200。Actions停止時にEIPの古い接続IDで権限エラーとなりましたが、状態再取得後の再実行で解放成功（run `46829005718` attempt 2）。現在はALB・NAT・EIPなしです。公開IPv4の残存も0を確認しました。
- ALBなしのアプリdeploy（run `46825503286`）成功。release `chatapp:3`だけを登録し、serviceは`chatapp:2`・0タスク・接続なしを維持。
- Google/Xは認証画面へのredirectまで確認。ご本人のログイン完了と旧Google Secret失効確認は、ユーザーの指示によりスキップ（未検証）です。
- **INFRA_AUTOMATION_ENABLED=true、INFRA_SCHEDULE_ENABLED=true**。workflowもactiveで、定期運用を有効化しました。修正後の夜間reconcile（run 46880470533）成功。停止済みのEIP等を再作成しないことを確認。
- `INFRA_APPLY_ENABLED=false`。永続基盤のActions applyは本番Environmentのレビュー必須・自己承認禁止・main限定です。所有者本人が開始したapplyを本人だけで承認する運用はできません。日次runtime・アプリdeployはこのEnvironmentを使いません。
- 一時CloudFormation防護IAM roleとpolicyは削除済み。元ECSは保持されています。
- Git履歴清掃は未実施。開発DB passwordとTLS鍵は交換済み。旧Google Secretの失効状態はご指定で未確認のままです。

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
- 旧Google Secret、旧開発DB password、旧開発TLS秘密鍵は履歴に残存。開発DBは別コンテナから新passwordの成功・旧passwordの拒否を検証し、volumeを保持。TLS鍵・証明書も新規発行。Google側の失効状態はご指定で未確認です。
- Vercel productionのOAuth／NextAuth／BFF値は調査した履歴と不一致。全経路での非漏えいを保証するものではありません。
- GitHub Secret名の一覧は`AWS_GITHUB_ACTIONS_ROLE_ARN`のみ。値の取得は行っていません。AWS認証はOIDCで成功。既存Codecov checkも成功。
- `db/.env.db`・`nginx/certs/key.pem`のGit追跡解除はPush済み。過去のblobは残ります。force pushは行っていません。
- 値はコード・plan・チャットに出さず、SSMとGit除外・権限600の入力を使用。適用済みの一時秘密値ファイルは削除しました。現用値はSSMに保管しています。

詳細：[CREDENTIAL_ROTATION.md](terraform/CREDENTIAL_ROTATION.md)、[SECURITY.md](terraform/SECURITY.md)。

## テスト

| 範囲 | 確認結果 |
|---|---|
| Terraform | 3構成fmt／validate、runtime mock 6件成功。persistent反映後plan変更なし。GitHub validate／plan成功 |
| Python運用処理 | 37件成功。時間境界、依存関係、実タスク停止待ち、夜間deploy、部分失敗、秘密値の扱いなど |
| バックエンド | 135 examples成功。GitHub backend CI成功 |
| フロントエンド | 191 tests・TypeScript・lint・build成功。GitHub frontend CI成功 |
| ローカル本番構成 | Rails／Nginx＋一時DBでready 200、時間外API 503、nginx構文成功 |
| AWS実機 | DB・TLS・データ／schema・ECS／ALB・HTTPS・Vercelログイン／CRUD・稼働中／停止中／実時刻の夜間deploy・Actions起動／停止成功。修正後の連続停止と初回定期起動は次回確認 |

ローカルの時刻差し替えテストは、実際の日曜・夜間の運用観測とは区別します。

## 料金と資料

既存の12月モデル：**日次稼働65.61 USD／月、同構成の常時稼働124.66 USD／月**（税抜概算）。サービス別内訳・単価・転送量等の前提は[COSTS.md](terraform/COSTS.md)。復元用snapshotの追加保管、移行検証中の稼働延長、転送量超過などは別途増えます。直近11月実績1.29 USDはアプリが停止していた別条件です。

- 概念・構文・設計理由：[LEARNING_GUIDE.md](terraform/LEARNING_GUIDE.md)
- 実行手順：[ROLLOUT.md](terraform/ROLLOUT.md)
- 管理移管の判断・証跡：[PHASE2_CLOUDFORMATION.md](terraform/PHASE2_CLOUDFORMATION.md)
- 検証項目：[VERIFICATION.md](terraform/VERIFICATION.md)

ユーザーの包括承認と管理解除の明示承認に基づき進めています。既存READMEのユーザー変更を保持し、`.DS_Store`・エディター設定・coverage・`README_2.md`等の無関係な差分はコミット対象から外しています。

## 21時台の停止処理修正

AWS ProviderがNAT削除前のEIP接続IDで解除APIを呼ぶ問題を実機で確認しました。EIP 1個が残ったため、最新plan（EIP 1削除、接続IDなし）でActionsを再実行し、解放を確認しました。RDS・ECSは停止したままでした。

今後は「NAT等を削除しEIPを一時保持 → 新しいplanでEIPを解放」の2段階です。停止済み・途中失敗・外部削除時にEIPを再作成しないテストを追加しました。修正後の連続処理を稼働中のNATから確認する試験は、営業時間外のため次の稼働・停止時に残ります。夜間に検証目的でアプリやNATを再作成しません。

## 残る確認と運用上の制約

- 21時台の確認時点では、`schedule`イベントによる自動実行の記録はまだありません。default branch=main、workflow=active、必要フラグ=true、同じ処理の手動Actions成功を確認済みです。初回の自動実行は未観測です。
- 12月3日06:00の定期起動・07:00のAPI公開、次の19:00に新しい2段階停止が連続成功すること。手動Actionsでの起動、NAT削除、再planでのEIP解放は個別に実証済みです。
- 日曜日の実時刻で停止を維持すること。曜日・時間境界の自動テストは成功しています。
- Google/X本人ログインと旧Google Secret失効確認はご指定によりスキップ。Git履歴の書き換えも未実施です。
- 永続基盤のActions applyは`INFRA_APPLY_ENABLED=false`。必須レビュー・自己承認禁止を維持しており、本人開始のapplyを本人だけで承認できません。日次runtime・アプリdeployは稼働しています。

EIPが停止試験の不備で約5時間残存したため、その分のIPv4料金は概算0.03 USD程度（税抜、請求未確定）増えます。現在は解放済みです。State・DB storage・snapshot・ECR等の必要な固定費は残ります。
