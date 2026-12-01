# AWS反映前のplan結果（2026-12-01）

以下は**第1段階の反映前に取得したplanの記録**です。その後bootstrapの1 import・19作成は承認・実行済みで、S3移行後の再planは変更なしでした。[実行記録](PHASE1_APPROVAL.md)を参照してください。永続基盤・runtimeは未反映です。移行前の保存済みplanは使わず、次の段階でS3 Stateから再取得して提示します。

## 実際のplan集計

Terraform 1.17.2 / AWS Provider 6.74.0 / 東京 `ap-northeast-1` / account `204681964164`。

| 対象 | import | 新規作成 | 更新 | 削除・置換 |
|---|---:|---:|---:|---:|
| bootstrap | 1 | 19 | 0 | **0** |
| 永続基盤 | 36 | 9 | 5 | **0** |
| runtime初回（enabled=true） | 1 | 6 | 1 | **0** |

importは「既存リソースをStateの管理対象として記録すること」です。更新を伴うimportもあるため、import数と更新数は重複し得ます。新規作成数にはIAM policy、S3設定、Listenerなども含み、課金サービスの台数ではありません。

```text
bootstrap: Plan: 1 to import, 19 to add, 0 to change, 0 to destroy.
persistent: Plan: 36 to import, 9 to add, 5 to change, 0 to destroy.
runtime: Plan: 1 to import, 6 to add, 1 to change, 0 to destroy.
```

## NAT方式への変更差分

runtimeの新規6件：

| Terraformアドレス | 作成予定 |
|---|---|
| `aws_eip.nat[0]` | NAT用Elastic IP 1個 |
| `aws_nat_gateway.app[0]` | Public NAT Gateway 1台、Public SubnetのAZ 1a |
| `aws_lb.app[0]` | `ecs-alb`、既存Public Subnet 2個 |
| `aws_lb_listener.http[0]` | HTTPからHTTPSへ転送 |
| `aws_lb_listener.https[0]` | ACM証明書と永続Target Groupを利用 |
| `aws_route53_record.api[0]` | `api.chatroomblog.com`のAliasを新しいALBへ向ける |

既存ルート1件のimport＋更新：

```text
aws_route.nat[0]
  import ID: rtb-01354b14debc79eeb_0.0.0.0/0
  route_table_id: rtb-01354b14debc79eeb
  destination_cidr_block: 0.0.0.0/0
  nat_gateway_id: nat-055cf49e1456f655c -> (known after apply)
  現在の状態: blackhole
```

`known after apply`は、新しいNATを作った時にIDが確定するという意味です。初回は`adopt_legacy_nat_route=true`で既存ルートを取り込み、同じルートの宛先を更新します。以降はfalseのままです。永続側のアプリRoute Tableは`ignore_changes = [route]`とし、このルートを二重管理しません。

Interface Endpointは0件です。S3 Gateway Endpointは永続側に1件作成予定です。現在AWSにS3 Endpointが存在しないため初回作成となり、その後は削除しません。ECSは既存Private Subnet・Public IPなし、RDSもPrivate Subnet・`publicly_accessible=false`を維持します。RDS側にはNAT向けデフォルトルートを作りません。

## 永続側の変更

既存VPCはState内の`aws_vpc.main`を継承し、変更なしです。既存Subnet・Route Table・SGとルール・ECR・ECS・Target Group・DNS・ACM等36件を取り込みます。

新規9件：DB用Subnet、Route Table関連付け、S3 Gateway Endpoint、RDS、タスク実行role、タスクrole、実行roleの標準policy関連付け、SSM読取policy、非機密設定のSSM parameter。

更新5件：

| 対象 | 現在 → 予定 |
|---|---|
| DB Subnet Group | 削除済みSubnetを、新規DB Subnetに置き換える |
| ECS Cluster | Container Insights enhanced → disabled |
| ECS Service | ECS Exec enabled → disabled。希望タスク数・タスク定義・ALB接続は変更管理対象から除外 |
| CloudWatch Logs | 保持1日 → 7日。障害調査に必要な期間を確保 |
| Target Group | `/health` → DB接続も確認する`/health/ready`、正常判定5回 → 2回、drain 300秒 → 30秒 |

RDSは現在存在しないため新規復元です。ECSと同じAZ 1aのPrivate Subnetに配置します。元の`chat-app-db-snapshot`はこのplanの管理対象に入れず、変更・削除しません。復元用コピー`chat-app-db-restore-pg17`の作成・PostgreSQL更新は、Terraform適用前の別途承認する操作です。

Vercel向けapex A・www CNAME、ACM・検証CNAMEは取り込むだけで、今回のplanでは変更なしです。

## bootstrapの変更

既存GitHub OIDC provider 1件を取り込みます。S3 bucket 1件と関連設定4件、GitHub用IAM role 4件とinline policy 10件を作成します。Stateを3キーで分離し、S3 native lockを使います。

日次roleは既定のVPC・Subnet・アプリRoute Table・APIレコードを対象にします。NAT/EIPの作成・削除は`Project=chatapp`、`Lifecycle=runtime`のタグ条件で制限し、S3 Gateway Endpointを含む恒久リソースの削除を拒否します。IAMだけでなくplan検査でも許可resource種別を制限します。

## 今回のplanの前提と限界

- この表の初回planはS3作成前のローカルStateで取得しました。現在はbootstrap／persistentをS3へ移行済みです。
- runtimeはGit除外された`.infra-local/runtime-plan-review/`へ構成をコピーし、**S3 backend宣言だけ外した調査用ディレクトリ**で取得しました。実AWSのルートを読み取ってimportを計画しています。運用版`runtime/`のS3設定は維持しています。
- 保存済みplan・JSON・詳細ログはローカル一時領域`/private/tmp/chatapp-*.tfplan`、`/private/tmp/chatapp-*-plan.*`に置き、Gitへ登録しません。この調査用planをそのまま本番applyしません。
- CloudFormationがECS Cluster/Serviceをまだ所有しています。Retainによる管理解除が完了するまでは永続applyを拒否します。CREATE_FAILEDのサービスstackは個別確認が必要です。
- 復元用コピーはまだ存在しません。plan成功は、DBの復元成功や保存データの整合性を証明しません。
- 日次停止ではruntimeの7件を削除します。**まだ作成していないため、停止planはmockによる遷移テストまで**です。実際の削除planは初回構築後に取得します。
- IAMの実権限、サービスクォータ、DNS反映、Vercelからの接続、ALB着脱後のECS稼働は実AWS受入テストで確認します。

承認単位・コマンドは[ROLLOUT.md](ROLLOUT.md)、検証済み範囲は[VERIFICATION.md](VERIFICATION.md)、変更後の金額は[COSTS.md](COSTS.md)に記載しています。
