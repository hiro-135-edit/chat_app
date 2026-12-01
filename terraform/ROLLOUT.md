# AWS反映前に承認する変更

第1段階（BのS3・IAM・State移行）は2026-12-01に承認・実行済みです。[実行結果](PHASE1_APPROVAL.md)を参照してください。その他は未実行の手順です。各段階の最新planと影響を提示して承認を得ます。移行前の保存済みplanは再利用しません。

## 現状とバックアップ

- 移行前のローカルStateは `aws_vpc.main` とVPC一覧dataのみ。serial=1、lineage=`3a6184e0-cc9a-c5a7-4346-3e8873295e12`。現用はS3のpersistentキーで、内容は同一、lineageは`e023ea62-c345-8fd5-84a9-d397394d2cf4`です。
- 調査開始時SHA-256：`3f03e5804900bf9bd48d21f52da6fc341e6cf06ecff79788acfdb7db1b6cfe36`。
- 原本は上書きせず、ローカル `.infra-local/backups/terraform-before-20261201.tfstate` にコピー済み。Git除外・権限600。
- 元スナップショット `chat-app-db-snapshot`（2026-05-28 22:53 JST、暗号化、PostgreSQL 17.6）は変更・削除しない。
- 調査上は復元用データがこの時点までです。復元成功・データ整合性は実AWS検証まで未確認です。

## A. 機密情報の扱いを確定

[SECURITY.md](SECURITY.md) の履歴漏えい候補について、AWSアクセスキー・OAuth secret等の現用状況を確認して交換／失効する計画を別途承認します。履歴から削除しても既に取得された値は無効になりません。

現用値との読み取り照合は実施済みです。判明事項と未確認部分、交換順序は[CREDENTIAL_ROTATION.md](CREDENTIAL_ROTATION.md)を参照してください。

## B. State保存先とOIDC

**この節は実施済み操作の記録です。以下の初回作成・移行コマンドを再実行しないでください。**

変更予定：State用S3を1個作成、暗号化・versioning・公開禁止・TLS必須、既存OIDC providerをimport、CI用role4個と関連policyを作成。日次roleには恒久リソースの削除を拒否します。

```bash
terraform -chdir=terraform/bootstrap init
terraform -chdir=terraform/bootstrap plan -out=bootstrap.tfplan
terraform -chdir=terraform/bootstrap show -json bootstrap.tfplan | python3 scripts/infra/check_plan.py bootstrap
# 上記plan承認後だけ実行
terraform -chdir=terraform/bootstrap apply bootstrap.tfplan
```

第1段階の承認はS3作成とState移行の両方を含み、bootstrap自身と既存VPC Stateを別キーへ移行しました。実行時はコピー先・バックアップを照合しました。

```bash
cp terraform/backend.tf.example terraform/bootstrap/backend.tf
terraform -chdir=terraform/bootstrap init -migrate-state -backend-config=backend.hcl.example
cp terraform/backend.tf.example terraform/backend.tf
terraform -chdir=terraform init -migrate-state -backend-config=backend.hcl.example
terraform -chdir=terraform state list
```

移行前後でVPCのID・resourceアドレス・lineageを比較します。`terraform state rm` やState JSONの手編集で移行しません。S3はTerraform Lock用の `.tflock` 削除だけを許可し、State本体を日次roleで削除できないようにします。

## C. CloudFormationの管理を解除

最新の具体的な対象・差分・承認対象コマンドは[PHASE2_CLOUDFORMATION.md](PHASE2_CLOUDFORMATION.md)にあります。まずchange set作成だけを承認対象とし、ECSへの反映・stack削除は別に承認します。

ECS Clusterは `Infra-ECS-Cluster-chatapp-ecs-c4f10046`、サービスは `ECS-Console-V2-Service-nginx-task-service-vsvl6nbk-chatapp-ecs-e645b7c3` に登録されています。後者はCREATE_FAILEDです。

1. 最新テンプレート・stack状態・物理resource IDを取得する。
2. 対象ECSリソースを `DeletionPolicy: Retain` / `UpdateReplacePolicy: Retain` で残す変更を具体化する。
3. **CREATE_FAILED stackは通常の移管と同じ手順を盲目的に適用しない。** 状態回復やchange setの実行可能性を確認し、desiredCount=0を維持する変更計画を別途提示する。
4. Retain設定を確認したうえでCloudFormation管理から解放し、ECS自体が残っていることを確認する。
5. `python3 scripts/infra/preflight.py` が成功してから永続Terraformを適用する。

現在のコードはこの前提が満たされないCI applyを拒否します。失敗stackを単純削除してECSを失う操作は行いません。旧スケジューラー4件はDISABLEDのまま維持します。古いLambda・IAM・ログ・失敗stackの一括削除も今回の反映に含めません。

参考：[Retainを使う移管](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/refactor-stacks.html)。失敗stackの具体的な変更手順は、その時点の状態を調べて再提示する必要があります。

## D. 復元用コピーの作成と更新

変更予定：元スナップショットのコピーを新規作成し、**コピー側だけ**を現在作成可能な17系へ更新します。調査時点では17.12が候補です。追加スナップショット保管料が発生し得ます。

```bash
aws rds copy-db-snapshot --region ap-northeast-1 \
  --source-db-snapshot-identifier chat-app-db-snapshot \
  --target-db-snapshot-identifier chat-app-db-restore-pg17
aws rds wait db-snapshot-available --region ap-northeast-1 \
  --db-snapshot-identifier chat-app-db-restore-pg17
aws rds modify-db-snapshot --region ap-northeast-1 \
  --db-snapshot-identifier chat-app-db-restore-pg17 --engine-version 17.12
aws rds wait db-snapshot-available --region ap-northeast-1 \
  --db-snapshot-identifier chat-app-db-restore-pg17
```

実行直前に利用可能version・copyのEngineVersion・暗号化キーの状態を確認します。waiterが時間切れでも失敗確定とみなさず、状態を読み直します。[PostgreSQLスナップショット更新](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/USER_UpgradeDBSnapshot.PostgreSQL.html)

## E. 永続基盤のimport・復元

作成予定：DB用Subnet 1個・関連付け、S3 Gateway Endpoint、RDS、タスク用IAM2個とpolicy、非機密SSM設定。

更新予定：DB Subnet Groupの削除済みSubnetを置換、Container Insights/ECS Exec無効化、ログ保持7日、Target GroupのDB readinessチェックとdrain待ち30秒。

VPCの置換・RDS削除・既存ECRイメージ削除・元スナップショット削除はありません。復元時に同じDB識別子で別のRDSが既に存在していたら作成を中断し、その個体を調査・importする計画に切り替えます。

```bash
python3 scripts/infra/preflight.py
terraform -chdir=terraform plan -var-file=terraform.tfvars.example -out=persistent.tfplan
terraform -chdir=terraform show -json persistent.tfplan | python3 scripts/infra/check_plan.py persistent
# 同じplanの承認後だけ実行
terraform -chdir=terraform apply persistent.tfplan
```

初回は依存関係を確認しながら手動実施し、未承認の `-target` や `-auto-approve` で回避しません。新しいAWS環境に再構築する場合は `import_existing=false`、新しいOIDC・DNS・証明書検証レコード・初期task ARN等をその環境用に見直してください。現在のコードはこのアカウントへの移行用です。

## F. 秘密値と初回リリース

```bash
# まず対象のみ表示（AWS書き込みなし）
python3 scripts/infra/seed_secrets.py
# 対象・秘密値の管理方法を承認した後だけ実行
python3 scripts/infra/seed_secrets.py --execute \
  --input-file .infra-local/rotation/app-secrets.json
```

この処理は承認済みのDATABASE_URL・SECRET_KEY_BASE・BFF_SHARED_TOKEN・DEVISE_JWT_SECRET_KEYの4値を、権限600のJSONから読み、SSM Standard SecureStringへ登録します。旧タスク定義の秘密値は自動コピーしません。復元DBの宛先と4パラメーターすべての未作成を確認し、上書きは拒否します。CLI用一時ファイルは処理後に削除しますが、入力ファイルは作業完了後に別途処分します。値を引数・ログ・Git・Terraformへ渡しません。部分成功時は作成済みの名前を調べ、残りの扱いを決めてから再開します。

DBパスワードはスナップショットの状態を引き継ぐため、旧タスク値と一致するかを確認します。復元したDBのスキーマと現在のRailsマイグレーションも確認し、必要な `db:migrate` は別の変更承認を得て実施します。毎朝の起動時に勝手にmigrationはしません。

Vercel productionの `BACKEND_API_URL=https://api.chatroomblog.com` と、保持中タスク定義の `BFF_SHARED_TOKEN` の一致は読み取りで確認済みです。新しい値への切替後には再照合と実通信の確認が必要です。

GitHubへPushするファイル一覧・差分を確認し、Pushの承認を得ます。その後Environment `infra-production` にrequired reviewersとmain-only制限を設定します。最初は `INFRA_APPLY_ENABLED=false`。初回イメージの登録が済むまで定期実行を開始しないでください。

**有効化順序**：定期workflowをGitHub側で一時的に無効 → `INFRA_AUTOMATION_ENABLED=true` → アプリworkflowの手動build/publish → release ARN確認 → Gの初回runtime取り込み → 手動で起動停止受入テスト → 日次変更への包括承認 → 定期workflowを有効。変数だけ先にtrueにして未準備のschedulerを走らせません。

## G. runtime初回取り込みとblackholeルートの整理

永続側のRoute Tableは`route`を管理対象から外します。既存の`rtb-01354b14debc79eeb`に残る`0.0.0.0/0 → nat-055cf49e1456f655c`はblackholeです。このルートをruntimeの`aws_route.nat[0]`として**一度だけimportし、新しいNATに更新**します。重複ルートをCreateRouteで作ろうとしません。

永続基盤・State移行・秘密値と初回リリースの登録が完了し、許可時間内に初回構築するための承認を得た後に実施します。アプリを起動できる準備が整ってから有料のNAT・ALBを作ります。SSM設定は非機密です。

```bash
mkdir -p .infra-local
aws ssm get-parameter --name /chatapp/infra/runtime-config --region ap-northeast-1 \
  --query Parameter.Value --output text | python3 -c 'import json,sys; json.dump({"config": json.load(sys.stdin)},sys.stdout)' > .infra-local/runtime-input.json
terraform -chdir=terraform/runtime init -backend-config=backend.hcl.example
terraform -chdir=terraform/runtime plan \
  -var-file=../../.infra-local/runtime-input.json -var=enabled=true \
  -var=adopt_legacy_nat_route=true -out=initial-runtime.tfplan
terraform -chdir=terraform/runtime show -json initial-runtime.tfplan | python3 scripts/infra/check_plan.py runtime
# 上記planを承認した後だけ実行
terraform -chdir=terraform/runtime apply initial-runtime.tfplan
```

初回以降、`adopt_legacy_nat_route`は必ず既定値falseのままにします。毎朝importし直すと、前夜に削除したルートが見つからず失敗します。既にblackholeルートが別途消されていれば初回もfalseとして新規作成を計画します。日次停止でroute・NATを削除してからEIPを解放します。S3 Gateway Endpointのルートは削除しません。

## H. 定期実行の承認

定期的に行うAWS変更は、対象を限定したALB・NAT Gateway・Elastic IP・NATルート・API Aliasの作成削除、ECSの接続と数の変更、RDSの起動停止です。毎回planをログ表示して許可対象を検査します。これらの継続実行について承認を受けてから有効化します。恒久基盤の変更はその都度、別planとEnvironment承認が必要です。

受入手順は [VERIFICATION.md](VERIFICATION.md) を参照してください。稼働時間外に手動起動するoverrideはありません。承認済みテストも月〜土の許可時間内に行います。
