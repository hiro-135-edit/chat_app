# このプロジェクトで学ぶTerraformと運用設計

このファイルはREADMEとは別の学習資料です。**TerraformはAWSの望ましい構成を宣言し、Stateに記録された管理対象と照らし合わせて変更を計画します。コードを書いただけではAWSは変わりません。** 現在の実施状況は[INFRA_STATUS.md](../INFRA_STATUS.md)を確認してください。

## ファイルと担当

| 場所 | 役割・設計理由 |
|---|---|
| `main.tf` / `variables.tf` | Terraform・Providerのバージョン、東京リージョン、対象アカウント、入力を固定して誤操作を防ぐ |
| `vpc.tf` | 既存の`aws_vpc.main`を同じアドレスで引き継ぐ |
| `network.tf` | Subnet、IGW、Route Table、関連付け、無料のS3 Gateway Endpoint |
| `security_groups.tf` | 通信許可。本体とルールを別resourceにし、SG間の循環参照を防ぐ |
| `rds.tf` | コピーしたスナップショットからDBを復元。非公開・Single-AZ・削除保護・バックアップを設定 |
| `ecs.tf` | Cluster、サービス、Target Group、ログ。タスクの希望数は起動停止処理に任せる |
| `ecr.tf` | Rails/Nginxのイメージ保管先。未配信イメージを誤削除しないため自動削除は未導入 |
| `dns.tf` | ACM・検証CNAME・Vercel向けDNSを維持。日次で変わるAPI Aliasは含めない |
| `iam.tf` | コンテナ起動用execution roleと、アプリが使うtask roleを分離 |
| `outputs.tf` | 日次処理が必要なIDを、秘密値を含まないSSM設定へ出力 |
| `imports.tf` | 既存AWS IDとTerraformの管理アドレスの対応 |
| `bootstrap/main.tf`・`state.tf`・`iam.tf`・`outputs.tf` | State用S3、OIDC認証、CI用IAM、保存先等の出力 |
| `runtime/main.tf`・`alb.tf`・`nat.tf`・`dns.tf` | 日次で作成・削除するALB、Listener、NAT、EIP、ルート、Alias |
| `backend.tf` / `backend.hcl.example` | S3保存先とLockの指定。初回移行済み。`.example`のbackend宣言は移行用の雛形 |
| `.terraform.lock.hcl` | Providerのバージョンとチェックサム。Gitへ登録するファイル |
| `../scripts/infra/control.py` | 時刻・起動準備・停止待ち・デプロイ順序の制御。Terraform単独では表しにくい稼働状態を確認する |

`.tf`ファイルは同じディレクトリ内で一つの設定として読み込まれます。ファイル名の順番でリソースを作るのではなく、値の参照から依存関係が決まります。

## Stateを3つに分ける理由

StateはリソースのIDと設定を記録する管理台帳です。bootstrapはS3/IAM、persistentはVPC/RDS等、runtimeは日次削除対象を持ちます。毎日の停止操作が永続基盤の削除計画にならないように分離します。ECSサービス自体は残せるため、ECSだけの4つ目のStateは作りません。

S3のキーは`bootstrap/terraform.tfstate`、`persistent/terraform.tfstate`、`runtime/terraform.tfstate`です。日次roleはruntimeだけ、plan/apply roleはpersistentだけにアクセスします。日次処理は永続State全体を読む代わりに、SSMの非機密設定を読みます。

`use_lockfile = true`は、同じStateを複数処理が同時に書き換えるのを防ぐ仕組みです。S3の`.tflock`を使用するのでDynamoDBは不要です。ただし、ECSのCLI操作や複数State全体の順序までは保護しません。そのためGitHub Actionsの共通concurrencyも使います。

Stateの`lineage`は系統の識別番号、`serial`は更新番号です。今回のS3移行ではこれらのmetadataが変わりましたが、resourceアドレス・AWS ID・属性・outputは同一でした。[照合結果と原因調査](PHASE1_APPROVAL.md)を記録しています。移行前のplanを再利用せず、現用S3 Stateから作り直す理由の一つです。

## 実際に使っている構文

| 構文 | 意味・この構成の例 |
|---|---|
| `terraform {}` | 必須バージョン・Provider・backendを指定 |
| `provider "aws" {}` | 接続先を指定。認証情報はコードに書かず、CLI認証またはOIDCを使用 |
| `resource "aws_vpc" "main"` | AWSリソースの管理を宣言。`aws_vpc.main`はTerraform内の名前 |
| `data` | AWS情報の読み取り。作成は行わない |
| `variable` / `type` / `validation` | 外から渡す値・型・制約。元snapshotの誤指定等を検出 |
| `locals` | 設定内で再利用する計算値・共通値 |
| `for_each` / `each.key` / `each.value` | Subnetのような名前付きの複数設定を展開。並び順の変更でアドレスがずれにくい |
| `count = var.enabled ? 1 : 0` | 条件式で日次リソースを1個または0個にする。0にすると削除planになる |
| `[for key in ... : ...]` | 一覧から別の一覧を作る。Stateごとの許可ARN等に使用 |
| `toset` / `concat` / `try` | 重複のない集合、配列の連結、値がない場合の代替。停止中のNAT outputにはnullを返す |
| `"${...}"` | 文字列内へ値を埋め込む。アカウントIDやS3キーをARNに組み立てる |
| `jsonencode` | HCLの設定をJSONへ変換。IAM・S3 policyやSSMの非機密設定を生成 |
| `import` | 既存AWS IDをresourceアドレスへ対応付ける。planで確認し、applyで取り込みを確定 |
| `output` | 管理対象のID等を外へ渡す。秘密値は出力しない |
| `lifecycle { prevent_destroy = true }` | 削除・置換を拒否する。resourceブロック自体を消すと保護もなくなるため、IAMやplan検査を併用 |
| `ignore_changes` | 他の処理が管理する属性を、通常のTerraform更新から除外する |

例えばNATの`allocation_id = aws_eip.nat[0].id`は「EIPができてからNATを作る」という依存関係になります。ルートもNATのIDを参照します。削除は逆順の「ルート → NAT → EIP」になります。別StateにあるECSの実タスク停止は、このグラフとは別にPython側で待機します。

## TerraformとアプリCIの担当

Terraformはネットワーク・サービス本体・DB等の構成を管理します。希望タスク数とALB接続は起動停止処理が、タスク定義の新revisionはアプリCIが管理します。Terraformがこれらを元に戻さないよう`ignore_changes`を指定しています。

永続側のアプリRoute Tableも、NATルートを二重管理しないよう`route`を無視します。ルート本体はruntimeが所有します。初回のblackholeルートだけ`adopt_legacy_nat_route=true`で取り込み、その後はfalseに戻します。

## 秘密値と削除保護

`sensitive = true`は画面表示を隠す指定で、Stateへ秘密値を保存しない指定ではありません。この構成では秘密値をTerraformへ渡さず、SSM SecureStringからECSへ注入します。GitHubのAWS認証はOIDCによる一時的な認証なので、長期アクセスキーをSecretsへ追加しません。

S3は公開禁止・SSE-S3暗号化・versioning・HTTPS必須です。`prevent_destroy`に加え、bucket policyでbucketとState本体・過去versionの削除を拒否します。`.tflock`は処理後に削除する必要があるため保護対象から分けます。RDSにはTerraformの保護とAWSの`deletion_protection`を両方設定します。

## コマンドを使い分ける

```bash
# 整形と構文検証（AWSリソースを変更しない）
terraform fmt -check -recursive terraform
terraform -chdir=terraform validate

# 差分を確認し、保存する（反映はしない）
terraform -chdir=terraform plan -var-file=terraform.tfvars.example -out=review.tfplan
terraform -chdir=terraform show -json review.tfplan | python3 scripts/infra/check_plan.py persistent

# 承認後だけ：確認したplanを反映
terraform -chdir=terraform apply review.tfplan

# 承認後だけ：既存Stateの保存先を移す
terraform -chdir=terraform init -migrate-state -backend-config=backend.hcl.example
```

`init`はProviderとbackendの初期化、`plan`は変更予定の作成、`apply`はその反映です。`init -migrate-state`はStateの書き込みを伴います。`plan`が成功しても、スナップショットのデータ整合性や実際の通信成功は保証されません。`destroy`はこの日次運用では使いません。

## MacとGitHub Actionsで同じProviderを使う

`.terraform.lock.hcl`にはバージョンだけでなく、配布物の改変を検出するチェックサムも入ります。Macで作ったlockにLinux用の`h1`がなく、CIの`init -lockfile=readonly`後のvalidateで不一致になりました。次のコマンドでHashiCorp署名付きの公式配布物を照合し、両OSのhashを追加しました。検証自体は無効化していません。

```bash
terraform -chdir=terraform providers lock -platform=linux_amd64 -platform=darwin_arm64
```

3つのState構成は同じAWS Providerを固定しているため、3つのlockファイルにも同じ検証済み情報を反映しています。参考：[providers lockの公式仕様](https://developer.hashicorp.com/terraform/cli/commands/providers/lock)。

参考：[Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)、[lifecycle](https://developer.hashicorp.com/terraform/language/meta-arguments/lifecycle)、[import](https://developer.hashicorp.com/terraform/language/import)。実行手順は[ROLLOUT.md](ROLLOUT.md)、今回の最初の承認範囲は[PHASE1_APPROVAL.md](PHASE1_APPROVAL.md)です。

## 実環境で分かった参照権限とRDS状態

Terraformの`plan`も、AWSの実物を読み取るrefreshを行います。S3 Gatewayの確認には`ec2:DescribePrefixLists`、SSMの設定確認には`ssm:DescribeParameters`が必要でした。秘密値の取得権限を増やさず、plan／apply roleだけに追加しています。`concat`は配列の連結、`contains`は要素の有無、`条件 ? 真の場合 : 偽の場合`は条件式です。`for_each`で共通化したroleにも、用途に応じた権限差を持たせられます。

RDSの`storage-optimization`はstorage変更後の最適化中です。[AWSの仕様](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_PIOPS.gp3.html)ではDB接続は可能なので、起動・deployでは`available`とともに受け入れます。ただし状態名だけで正常とは判断せず、Railsの`/health/ready`による実DB接続とALBのhealthyを待ちます。停止APIを呼べる状態かは別に扱います。

復元後はprivate subnetの一時Fargateタスクから読み取り専用でDBに接続し、TLS、テーブル、件数、未適用migrationを確認しました。今回のsnapshotはDB名が`postgres`でした。`database.yml`の見た目の名前だけで決めず、接続URLと実DBを照合します。検査のためにRDSをpublicへ変更する必要はありません。

## 日次処理の受入検証と有効化

`INFRA_AUTOMATION_ENABLED`はアプリ公開・手動運用の共通スイッチです。定期イベントだけは`INFRA_SCHEDULE_ENABLED`もtrueのときに実行します。これにより、ActionsのOIDC権限で停止／再起動を手動検証している途中に、20分間隔の定期処理が起動を挟むことを防ぎます。検証後に両方trueとして通常運用に移します。実処理は手動・定期とも同じ`control.py`です。

ECSサービスを再構築する際の初期task definitionも、実機で検証したSSM参照版`chatapp:2`へ更新しました。旧`nginx-task:16`は平文環境変数と旧DB接続情報を持つため、再構築時の初期値として使いません。既存serviceは`ignore_changes`により変更されず、起動時には運用処理がSSMにある最新releaseへ揃えます。変更後planも差分なしです。

実際のruntime roleではEIP作成後の`ec2:DescribeAddressesAttribute`が不足していました。[AWS Provider 6.74.0のEIP実装](https://github.com/hashicorp/terraform-provider-aws/blob/v6.74.0/internal/service/ec2/ec2_eip.go)が逆引きDNS属性を読むためです。CloudTrailの拒否とIAM simulationで確認し、runtime roleの参照policyだけを更新しました。plan／apply roleの権限と同様に、ローカルの管理者権限で成功することと、CI用の最小権限で成功することは別の検証です。

## NAT削除後にEIPを解放する理由

実AWSの停止で、NATの削除は成功しても、同じplanに残る古いEIPの`association_id`を使ってProviderが`DisassociateAddress`を呼び、権限エラーになりました。実際にはNAT削除により接続は解除済みでした。AWSで状態を再取得したplanを作り直すと、追加権限なしでEIPを解放できました。

日次停止では`retain_nat_eip=true`を一時的に使い、ALB・NAT・route・Alias等を削除してEIPを残します。次に`retain_nat_eip=false`の新しいplanを作り、最新状態でEIPだけを解放します。この変数は夜間にEIPを維持する設定ではなく、1回の停止処理の途中だけの設定です。

StateにNATとEIPの両方がある場合だけ2段階にし、すでに停止済みの場合は通常の差分なしplanを1回実行します。外部削除でStateが古い場合も、停止planに作成が含まれたら中間段階を飛ばし、最終停止planの作成は拒否します。これにより、20分間隔の停止確認でEIPを作り直すことを防ぎます。途中失敗時は通常の`reconcile`または`stop`で再開でき、`destroy`やState削除は不要です。

この順序は[ProviderのEIP削除実装](https://github.com/hashicorp/terraform-provider-aws/blob/v6.74.0/internal/service/ec2/ec2_eip.go)と実AWSのエラーに基づきます。広範囲のIP接続解除権限はCI roleに追加していません。

EIPの`count = var.enabled || var.retain_nat_eip ? 1 : 0`では、`||`は論理OR（どちらかがtrue）、`? 1 : 0`は条件によって個数を選ぶ式です。通常稼働か停止の中間段階だけEIPを1個管理し、最終停止では0個にします。
