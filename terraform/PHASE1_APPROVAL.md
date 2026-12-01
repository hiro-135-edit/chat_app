# 第1段階：S3・OIDC用IAMの作成とState移行の承認資料

2026-12-01。**ユーザーの「第1段階を承認する」を受け、下記の作成・import・State移行を実施しました。** 承認時の計画を残し、末尾に結果と注意点を記録しています。この承認は第2段階以降へは引き継ぎません。

対象はAWS account `204681964164`、東京リージョンです。目的は、既存VPCの管理記録を保持したまま、Stateを安全にS3へ保存できる状態にすることです。

| 操作 | 具体的な対象・影響 |
|---|---|
| S3作成 | `chatapp-tfstate-204681964164-ap-northeast-1` 1個。Block Public Access、SSE-S3、バージョニング、HTTPS強制 |
| S3削除防止 | `prevent_destroy`・`force_destroy=false`、bucket削除および3つのState本体・過去バージョンの削除をbucket policyで拒否。Lockファイルの削除は許可 |
| IAM作成 | `chatapp-plan`・`chatapp-apply`・`chatapp-runtime`・`chatapp-deploy` の4 roleとinline policy 10個 |
| OIDC import | 既存`token.actions.githubusercontent.com` provider 1個をbootstrap Stateへ取り込む。provider自体の更新なし |
| State移行 | bootstrap → `bootstrap/terraform.tfstate`、既存VPC → `persistent/terraform.tfstate`。元の記録・lineageを照合 |
| runtime初期化 | `runtime/terraform.tfstate`を保存先としてS3 backendを初期化。実Stateオブジェクトは、後日承認する初回runtime反映時に作成 |

S3設定4件もTerraform上は個別resourceなので、planは **1 import・19作成・0更新・0削除** です。EC2の作成・変更権限は必要なAPI名を列挙し、`ec2:Create*`・`ec2:Modify*`を除去しました。plan/apply roleのStateアクセスはpersistent、日次roleはruntimeだけです。bootstrapの変更・Stateは手元のCLI認証で管理します。

OIDCの信頼先は `hiro-135-edit/chat_app` のmainです。applyだけは`infra-production` Environmentを要求します。既存CI roleは変更しません。この段階ではアプリやDBを起動しません。ALB/NAT/EIP、スナップショット操作、CloudFormation移管、機密情報の交換・失効、GitHub設定、Pushは承認範囲に含みません。

費用はState用S3の保存・リクエスト等です。試算では月0.05 USDを予算枠として見込み、固定料金のDynamoDBやKMSキーは追加しません。IAM/OIDCの作成自体に時間課金はありません。実請求額はStateの更新・過去バージョン数で変わります。

## planと実行コマンド

プロジェクト直下から実行します。plan本文はローカルの `/private/tmp/chatapp-phase1-bootstrap-plan.txt`、保存済みplanは `/private/tmp/chatapp-phase1-bootstrap.tfplan` です。適用直前に設定とAWS状態の変化を確認し、差分が変わった場合は再提示します。

```bash
# 実施済み：検証と読み取りplan
terraform fmt -check -recursive terraform
terraform -chdir=terraform/bootstrap validate
terraform -chdir=terraform/bootstrap plan -input=false \
  -out=/private/tmp/chatapp-phase1-bootstrap.tfplan
terraform -chdir=terraform/bootstrap show -json /private/tmp/chatapp-phase1-bootstrap.tfplan \
  | python3 scripts/infra/check_plan.py bootstrap

# 以下は承認後だけ：既存Stateを追加バックアップ
umask 077
mkdir -p .infra-local/backups/phase1
cp -n terraform/terraform.tfstate .infra-local/backups/phase1/persistent-before.tfstate

# 保存した、承認対象のplanを適用
terraform -chdir=terraform/bootstrap apply -input=false /private/tmp/chatapp-phase1-bootstrap.tfplan

# bootstrap Stateもバックアップしてから移行
cp -n terraform/bootstrap/terraform.tfstate .infra-local/backups/phase1/bootstrap-before.tfstate
cp -n terraform/backend.tf.example terraform/bootstrap/backend.tf
terraform -chdir=terraform/bootstrap init -migrate-state -backend-config=backend.hcl.example
cp -n terraform/backend.tf.example terraform/backend.tf
terraform -chdir=terraform init -migrate-state -backend-config=backend.hcl.example
terraform -chdir=terraform/runtime init -backend-config=backend.hcl.example
```

コピー先が存在する場合は内容を比較し、古いファイルを新しいバックアップと誤認しません。`init -migrate-state`の対話では、移行先・既存Stateを確認してコピーを許可します。`-reconfigure`で移行を省略したり、`state rm`やState JSONの手編集を行ったりしません。

## 成功判定と失敗時の復旧

1. S3のリージョン・Block Public Access全4項目・暗号化・versioning・bucket policyを読み取り確認する。
2. 4 roleの信頼先・権限を確認する。S3 State本体の削除が拒否され、`.tflock`の作成・削除が可能な設定であることを確認する。
3. 移行前後の`terraform state pull`を権限600のローカルファイルへ保存し、lineage・resourceアドレス・IDを比較する。State本文をログに出さない。
4. persistentの管理対象が`aws_vpc.main`、VPC IDが`vpc-0f6301c1d3dfefc55`のままであることを確認する。移行前serialは1、lineageは`3a6184e0-cc9a-c5a7-4346-3e8873295e12`。
5. bootstrapの再planで差分なしを確認し、`INFRA_STATUS.md`に作成済み・移行済み・未実施を記録する。

失敗した場合はState保存先とAWS実体を読み直し、残ったリソースを一括削除しません。移行前バックアップとS3 versionを保持したまま、どこまでコピーされたか確認して再開手順を提示します。Lockは所有する処理が終了していると確認するまで強制解除しません。保存先の誤りやState差異があれば、以降のapplyを止めます。

S3の削除拒否は意図的な設定です。将来バケット廃止・過去State削除が必要になったときは、別の承認で保護解除から計画します。

## 実行結果（2026-12-01）

- 保存済みplanを適用：**1 import・19作成・更新0・削除0**。bootstrapの管理対象は合計20インスタンスです。`for_each`の展開があるため、State JSONの`resources`配列の長さとは一致しません。
- bootstrapとpersistentを`init -migrate-state`でS3へ移行。runtimeは同じバケットの別キーでbackend初期化済みです。runtimeのStateオブジェクト・AWSリソースはまだ作っていません。
- S3の東京リージョン、Block Public Access全4項目、SSE-S3/AES256、versioning、TLS強制・bucket/State削除拒否を取得して確認しました。
- IAM role 4個とinline policy 10個を確認。**移行後のbootstrap planはNo changes**で、実体とコードに差分がありません。GitHubからのOIDC認証の実行試験は未実施です。
- S3のversion履歴でbootstrap/persistentの`.tflock`作成と削除を確認。残存Lockなし。runtimeのLock実動作は初回plan時に確認します。
- 移行前後のStateを全項目比較し、**lineage/serial以外は同一**でした。persistentの管理対象はVPC 1個のまま、アドレスとIDも維持しています。

### lineageとserialの変更

| State | 移行前lineage / serial | 移行後lineage / serial |
|---|---|---|
| bootstrap | `89b3464b-fd59-a2b1-35b9-a139895b6959` / 20 | `2bf57cea-1109-e619-58f8-3a0ed59d08f5` / 1 |
| persistent | `3a6184e0-cc9a-c5a7-4346-3e8873295e12` / 1 | `e023ea62-c345-8fd5-84a9-d397394d2cf4` / 1 |

lineageはStateの系統を識別する番号、serialはその系統内の更新番号です。識別番号が変わったため照合を一度停止し、内容・保存履歴・公式実装を調査しました。Terraform 1.17.2のS3既定workspaceでは、保存先のStateが未作成のとき、`PersistState`の再読み取りでmetadataを初期化してlineageを生成する経路があります。今回の「S3に初めて保存、内容同一、serial=1」という結果はその実装と一致します。内部の実行traceは取得していません。

参照：[S3のStateMgrと既定workspace](https://github.com/hashicorp/terraform/blob/v1.17.2/internal/backend/remote-state/s3/backend_state.go)、[remote.StateのrefreshState/PersistState](https://github.com/hashicorp/terraform/blob/v1.17.2/internal/states/remote/state.go)、[migrationのmetadata処理](https://github.com/hashicorp/terraform/blob/v1.17.2/internal/states/statemgr/migrate.go)。

管理対象の欠落や内容差分はなく、**S3側を今後の保存先として使います**。識別番号を戻すための`state push -force`やJSON手編集は行いません。移行前の保存済みplanは再利用せず、次の操作はS3 Stateから新しいplanを作成します。旧ローカルStateを現用として使わないでください。

証跡はGit除外・権限600の`.infra-local/backups/phase1/`に保存しています。`*-before.tfstate`・`*-after.tfstate`と`verification.json`で内容を再照合できます。元VPC StateのSHA-256は承認前の値を維持しています。復旧が必要な場合は現S3を再バックアップし、最新versionと旧バックアップを比較した具体的な復旧案を別途承認します。

適用ログ：`/private/tmp/chatapp-phase1-bootstrap-apply.txt`。移行後plan：`/private/tmp/chatapp-phase1-bootstrap-post-plan.txt`。RDS、CloudFormation、秘密値、Push、定期実行はこの段階で変更していません。
