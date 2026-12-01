# AWSインフラのTerraform管理

東京リージョンの個人開発環境です。**月〜土 07:00〜19:00 JSTにAPIを公開し、06:00から準備します。日曜は準備も行いません。** RDS・ECSの起動には時間がかかるため、06:00開始でも07:00の正常稼働を保証するものではありません。

2026-12-01、第1段階の承認を受けてS3・CI用IAMを作成し、既存OIDCをimportしました。bootstrap／既存VPC StateはS3移行済み、runtime backendも初期化済みです。RDS復元・CloudFormation移管・秘密値交換・Push・定期実行は未実施です。最新状況は[INFRA_STATUS.md](../INFRA_STATUS.md)を参照してください。

- [変更予定・承認単位](ROLLOUT.md)
- [読み取りで取得したplan結果](PLAN.md)
- [サービス別料金試算](COSTS.md)
- [機密情報とGit履歴の調査](SECURITY.md)
- [検証内容と実AWSでの受入手順](VERIFICATION.md)
- [第1段階の承認範囲・実行結果](PHASE1_APPROVAL.md)
- [READMEとは別のTerraform学習資料](LEARNING_GUIDE.md)
- [機密情報の現用確認・交換計画](CREDENTIAL_ROTATION.md)
- [次のCloudFormation移管計画](PHASE2_CLOUDFORMATION.md)

## 1. 構成とコストの考え方

Fargateは既存と同じ0.5 vCPU・1 GB、タスク1個です。RDSはPostgreSQL 17系、`db.t4g.micro`、Single-AZ、gp3 20 GBを復元先にします。Public NAT Gatewayを1台だけ日次作成し、Elastic IPも日次解放します。Interface Endpointは作成しません。SSM Standard SecureStringを使い、Secrets Managerの保管料を避けます。Container Insightsは無効、アプリログ保持は7日です。

ECS・RDS本体・NAT Gatewayは同じAZ 1aに配置し、通常のDB通信・NAT通信でAZをまたぐ転送料を避けます。ECSとRDSにはPublic IPを付けず、NATはPublic Subnetに置きます。RDSのサブネットにはNATルートを追加しません。可用性より費用を優先するため、このAZの障害時にはアプリが停止します。RDSサブネットグループはAWS要件に従って2 AZを用意しますが、DB本体はSingle-AZです。ALBは2つのPublic Subnetに配置します。[Public NATの配置要件](https://docs.aws.amazon.com/vpc/latest/userguide/vpc-nat-gateway.html)

| State | ディレクトリ | 管理対象 | 日次削除 |
|---|---|---|---|
| `bootstrap/terraform.tfstate` | `bootstrap/` | State用S3、GitHub OIDC、CI用IAM | しない |
| `persistent/terraform.tfstate` | このディレクトリ | VPC、Subnet、SG、RDS、ECR、ECSサービス、Target Group、ACM、永続DNS、S3 Gateway Endpoint、タスク用IAM | しない |
| `runtime/terraform.tfstate` | `runtime/` | ALB、Listener、API Alias、NAT Gateway、Elastic IP、NAT向けルート | する |

当初の4 State案から3 Stateへ簡素化しました。**ECSサービスをALB未接続・タスク0で作成できる形にしたため、ECS専用Stateは不要です。** 日次処理はECSのALB接続を着脱します。Target Group自体は永続化します。アプリ用Route Table本体は永続側ですが、`0.0.0.0/0`ルートはruntimeが所有します。永続側は`ignore_changes = [route]`として日次ルートを消さないようにします。

runtimeは永続Stateを丸ごと読まず、SSMの `/chatapp/infra/runtime-config` に出力した非機密のIDだけを読みます。永続側からruntimeへの参照がなく、循環依存を作りません。

```mermaid
flowchart TD
  S3[bootstrap: State S3 / OIDC] --> P[persistent: Network / DB / ECS service / Target Group]
  P --> M[SSM: non-secret resource IDs]
  M --> R[runtime: ALB / NAT / EIP / route / API Alias]
  R --> C[Controller: attach Target Group, scale ECS]
  P --> C
  D[App CI: immutable images / task revision] --> V[SSM: pending release ARN]
  V --> C
```

## 2. ファイルの役割

| ファイル | 内容 |
|---|---|
| `main.tf` / `variables.tf` | Terraform・AWS Providerの固定バージョン、リージョン、アカウント制限、入力 |
| `vpc.tf` | import済みの `aws_vpc.main` を同じアドレスで継承 |
| `network.tf` | Subnet、IGW、Route Table、関連付け、S3 Gateway Endpoint |
| `security_groups.tf` | SG本体と通信ルール。相互参照するSGはルールを別resourceにして循環を回避 |
| `rds.tf` | 承認済みスナップショットコピーからRDSを復元。保護・バックアップ設定 |
| `ecs.tf` | 永続ECSサービス、Cluster、Target Group、ログ |
| `ecr.tf` | 既存のRails/Nginxリポジトリ。未配信リリースの誤削除を避け、イメージ自動削除は未導入 |
| `dns.tf` | ACM・検証CNAME・Vercel向け既存DNS。API Aliasはruntime側 |
| `iam.tf` | コンテナ起動用execution roleとアプリ用task roleの分離 |
| `outputs.tf` | runtime向けの非機密情報をSSMへ出力 |
| `imports.tf` | 調査済みIDとresourceアドレスの対応。VPC以外はまだimportを確定していない |
| `bootstrap/main.tf`, `state.tf`, `iam.tf`, `outputs.tf` | 初期S3・OIDC・CI認証の設定を役割別に管理 |
| `runtime/main.tf`, `alb.tf`, `nat.tf`, `dns.tf` | 日次の作成・削除対象のみ |
| `backend.tf` / `backend.hcl.example` | 現用のS3 backend宣言と初期化設定。`backend.tf.example`は移行時の雛形 |
| `.terraform.lock.hcl` | Providerとチェックサムを固定。これはGitへ登録する |
| `../scripts/infra/control.py` | 時刻判定、依存関係の待機、起動停止、日次plan検査、リリース登録 |
| `../scripts/infra/preflight.py` | AWSアカウントとCloudFormation所有権を読み取り検査 |
| `../scripts/infra/seed_secrets.py` | 承認済み4値を権限600のJSONからSecureStringへ登録。旧タスクからの自動コピー・既存値の上書きは禁止 |

## 3. Terraform構文の学習

| 構文 | 意味と使用理由 |
|---|---|
| `terraform {}` | 必須バージョン、Provider、State保存先を指定。Terraformは1.17.2、AWS Providerは6.74.0に固定 |
| `provider "aws"` | AWSへの接続設定。認証はCLIまたはOIDC。`allowed_account_ids`で別アカウントへの誤操作を拒否 |
| `resource "種別" "名前"` | 管理対象を宣言。例：`aws_vpc.main` はTerraform内部のアドレスで、AWSの表示名とは別 |
| `data` | 既存情報の読み取り。リソースを新規作成しない |
| `variable` / `validation` | 外部入力と入力制約。復元元に元スナップショットを直接指定することを拒否 |
| `locals` | 同じ設定値をまとめる。秘密値の保管場所には使わない |
| `for_each` | 名前付きの複数リソースを作る。Subnetなどのキーがアドレスになり、順番変更による置換を避ける |
| `each.key` / `each.value` | `for_each`で処理している名前と設定値。例：`app_a`のCIDR・AZをSubnetに渡す |
| `string` / `bool` / `list` / `object` | 入力の型。文字列・真偽値・順序付き配列・項目名付きの設定を区別し、入力ミスを早く検出する |
| `count = var.enabled ? 1 : 0` | runtimeを存在させるかを切り替える。falseではruntime内だけが削除計画になる |
| `条件 ? 真の値 : 偽の値` | 条件式。日次作成の有無や、初回だけのimport対象を選択する |
| `toset(...)` / `[for ... : ...]` | 重複のない集合への変換と、配列の変換。import対象やIAMで許可するARN一覧を組み立てる |
| `concat(...)` / `try(...)` | 配列の連結と、評価できない場合の代替値。IAMの共通権限を結合し、停止中に存在しないNATのoutputはnullにする |
| `"${...}"` | 文字列への値の埋め込み。アカウントIDなどをIAM ARNへ安全に組み立てる。秘密値を埋め込む用途には使わない |
| `import` | AWSの既存IDとTerraformアドレスを関連付ける。planで確認し、applyでStateへの取り込みを確定 |
| `output` | 他の処理へ必要な値を渡す。パスワードや秘密値は出力しない |
| `jsonencode` | HCLのオブジェクトをJSONへ変換。IAMポリシーやSSMの非機密設定に使用 |
| `lifecycle.prevent_destroy` | リソースの削除・置換を拒否。**resourceブロック自体をコードから消すと保護は消える**ため、IAM拒否・plan検査と併用 |
| `lifecycle.ignore_changes` | Terraform以外が担当する特定属性を通常の更新差分から外す。全属性を無視する設定ではない |
| 参照による依存関係 | `aws_subnet.main["app_a"].id` のように値を参照するとTerraformが順序を判断する。Stateをまたぐ待機はPythonが担当 |
| `use_lockfile = true` | S3の `.tflock` でStateの同時更新を防ぐ。新規DynamoDBテーブルは不要 |

Stateや保存済みplanは機密情報を含み得ます。`sensitive = true` は表示を隠す機能で、Stateから値を消す機能ではありません。この構成では秘密値をTerraformに入力せず、タスク定義も秘密値ではなくSSM ARNを参照します。

参考：[S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)、[lifecycle](https://developer.hashicorp.com/terraform/language/meta-arguments/lifecycle)、[import](https://developer.hashicorp.com/terraform/language/import)。

## 4. ECSを誰が更新するか

| 属性・操作 | 唯一の更新担当 |
|---|---|
| Cluster・サービス名・ネットワーク・SG・ログ | 永続Terraform |
| `desired_count` | 起動停止コントローラー |
| `load_balancer` / ヘルスチェック猶予 | 起動停止コントローラー |
| `task_definition` の新規revision | アプリCI |
| 新しいrevisionをサービスに反映 | 昼はアプリCI、停止中の配信分は翌朝コントローラー |

Terraformは後者の属性を `ignore_changes` に指定します。サービス作成時だけ `initial_task_definition_arn` を使い、希望タスク数は0・ALB未接続で作成します。既存の `nginx-task:16` の秘密値をTerraformへ取り込むことはしません。

アプリCIはGit SHAタグでビルドし、ECR digestで固定した新しい `chatapp` タスク定義を登録します。SSM `/chatapp/infra/release` に最新revisionを保存し、古いworkflow実行番号による巻き戻しも拒否します。**夜間・日曜・desired_count=0・ALB未接続ではECSを更新しません。** 昼のデプロイでもdesired_countは変更しません。

## 5. 起動と停止

### 月〜土 06:00：準備

1. 現在の日本時間・アカウント・リリースARNを確認。イベントに書かれた古い時刻では判断しない。
2. 停止中RDSを起動要求。
3. runtimeの `enabled=true` をplan。許可したresource種別以外やGateway Endpointを含む場合は拒否。
4. 同じ保存済みplanをapplyし、ALB・Listener・Alias、Elastic IP、Public NAT、アプリSubnetのデフォルトルートを作成。S3宛ては永続Gateway Endpointを通る。
5. ALB active・NAT available・新NAT向けルートactive・RDS availableを確認。
6. ECSへTarget Groupと最新リリースを接続し、desired_countを1に変更。
7. ECS rollout完了、Target Group healthy、RailsのDB接続チェックを確認。

07:00になるとRailsの `OperatingHours` middlewareがAPIアクセスを許可します。ヘルスチェックだけは準備時間中も通ります。Vercelの静的ページやNextAuthのセッション機能自体を停止するものではありません。

### 月〜土 19:00：停止、日曜：停止維持

1. RailsのmiddlewareがAPIへの新規アクセスに503を返す。
2. ECS desired_countを0にし、running/pendingが0、追跡中タスクがSTOPPEDになるまで待つ。
3. `loadBalancers=[]`・desired_count=0でALBとの接続を外す。
4. runtimeの `enabled=false` をplan・検査・apply。Alias・Listener・ALBを削除。NAT向けルート → NAT Gateway → Elastic IPの順に削除・解放する。
5. RDSを停止し、stoppedを確認。RDS・元スナップショット・VPC・Gateway Endpointは削除しない。

ALB削除に失敗してもRDS停止を試みます。タスク停止が確認できない場合はNAT削除に進みません。NATが削除中の間はEIPを保持し、Terraformの依存関係で最後に解放します。起動途中の失敗は停止処理で片付けます。RDSがstarting等の過渡状態なら適切な状態まで待機します。時間切れ・強制キャンセル後は再実行で回復します。

ECSのrolling controllerは空のloadBalancersで接続解除でき、接続変更自体はdeploymentを起こします。タスク0を先に確認することで夜間の実タスク起動を避けます。[AWS UpdateService仕様](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_UpdateService.html#ECS-UpdateService-request-loadBalancers)

## 6. CI/CDと安全装置

- PR：`fmt`・`validate`・mock Terraformテスト・Pythonテスト。AWS OIDCは渡さない。
- 手動インフラplan：mainのみ。読み取りroleで保存済みplanを生成し、削除・置換を拒否。
- 手動apply：`inputs.apply=true` と `INFRA_APPLY_ENABLED=true` と `infra-production` Environmentの承認が必要。同じrunのplanだけを適用。
- 日次操作・デプロイ・インフラ変更：共通 `concurrency.group: chatapp-production`、実行中キャンセルなし、`queue: max`。既定の待機1件だけでは定期確認が待機中デプロイをキャンセルするため、最大100件の待機列を使う。待機後に現在時刻を再判定する。[GitHub concurrency仕様](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)
- **`INFRA_AUTOMATION_ENABLED` が未設定ならAWSに書き込むworkflowは動かない。** 有効化そのものを承認単位にする。
- 初回移行中は定期実行を無効のままにする。日中の恒久変更やEnvironment承認待ちは停止jobと競合し得るため、保守時には定期実行停止・実行中job確認を行い、終わったら復帰する。
- 手動CLIとActionsの排他は自動ではない。ローカルapply時はActionsを止める。S3 LockはTerraform Stateを守るもので、CLIのECS操作全体をロックするものではない。

GitHub cronは遅延・欠落することがあります。公開リポジトリで60日間活動がないと定期実行は無効化されます。20分ごとの再確認を設けていますが、GitHub障害時の**AWS課金リソースの停止・削除時刻は保証できません**。APIの営業時間はアプリ側でも制限します。厳密な停止期限が必要になったらAWS側の補助を別途検討します。[GitHub仕様](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

RDSは7日連続停止で自動起動するため、日曜も停止状態を確認します。停止中もストレージ・バックアップ料金は残ります。[AWS RDS停止仕様](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_StopInstance.html)

## 7. ローカル検証コマンド（AWS変更なし）

プロジェクト直下 `chatapp` で実行します。通常の `terraform test` は実AWSへapplyするテストも作れるため、ここでは `runtime/tests` の `mock_provider` があることを確認してください。

```bash
terraform fmt -check -recursive terraform
terraform -chdir=terraform init -backend=false
terraform -chdir=terraform validate
terraform -chdir=terraform/bootstrap init -backend=false
terraform -chdir=terraform/bootstrap validate
terraform -chdir=terraform/runtime init -backend=false
terraform -chdir=terraform/runtime validate
terraform -chdir=terraform/runtime test
python3 -m unittest discover -s scripts/infra/tests -v
ruby scripts/infra/tests/operating_hours_test.rb
python3 scripts/infra/audit_git_secrets.py
python3 scripts/infra/costs.py --year 2026 --month 12
```

S3移行後の作業ディレクトリでbackend設定を変更・再初期化する場合は、既存の `.terraform` と実際の保存先を先に確認します。`init -reconfigure` をState移行の代用品にしません。

AWS読み取りとローカルplan作成だけを行う場合：

```bash
terraform -chdir=terraform plan -var-file=terraform.tfvars.example -out=review.tfplan
terraform -chdir=terraform show -json review.tfplan | python3 scripts/infra/check_plan.py persistent
python3 scripts/infra/preflight.py
```

`plan` 成功は、存在しない復元用コピーから復元できることやCloudFormation移管済みであることを保証しません。適用前の条件と手順は [ROLLOUT.md](ROLLOUT.md) に従ってください。
