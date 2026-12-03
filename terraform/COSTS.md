# 月額料金の試算（2026-12-03、東京リージョン）

**NAT廃止・ECS Public IP構成は月約41.55 USD。従来の日次NAT構成65.61 USDから約24.06 USD（36.7%）削減します。** 同じ新構成の24時間稼働は77.91 USDです。請求実績ではなく税抜・割引なしの概算です。

## 前提と変更差分

- 2026年12月は31日・日曜以外27日。06:00準備、07:00〜19:00公開、停止10分。ECS/RDSは355.5時間、ALBとIPv4は端数を多めに取り378時間で計算。
- Fargate Linux/x86_64、0.5 vCPU・1 GB・1タスクを維持。Public SubnetのAZ 1aでPublic IPv4を自動割り当て。停止するとタスクのIPも解放され、EIPは予約しない。
- RDSはPrivate Subnet、db.t4g.micro Single-AZ、gp3 20 GB。ECSと同AZなので通常のDB通信はAZをまたがない。
- NAT時間23.436 USD、NAT EIP1.89 USD、NAT処理10 GBの0.62 USDを削除し、ECS IPv4の1.89 USDを追加。差額24.056 USD。
- ALB用IPv4は最小2個。スケール時やECSデプロイのタスク重複期間はIPv4等が増える。
- ALB平均0.1 LCU、ログ1 GB/月、課金対象バックアップ20 GB、ECR5.68 GB、通常DNS25,000クエリ、S3 State関連0.05 USDを仮定。
- 無料S3 Gateway EndpointはPublic Route Tableにも関連付け、S3向け経路を維持。Interface Endpointは作成しない。

## サービス別見積もり

| サービス | 常時稼働 USD | 日次稼働 USD |
|---|---:|---:|
| ECS Fargate (0.5 vCPU / 1 GB) | 22.92 | 10.95 |
| RDS db.t4g.micro Single-AZ | 18.60 | 8.89 |
| RDS gp3 20 GB | 2.76 | 2.76 |
| RDS billed backup 20 GB assumption | 1.90 | 1.90 |
| ALB hours | 18.08 | 9.19 |
| ALB LCU (0.1 average assumption) | 0.60 | 0.30 |
| ALB public IPv4 x 2 | 7.44 | 3.78 |
| ECS public IPv4 x 1 | 3.72 | 1.89 |
| NAT Gateway / EIP / NAT data | 0.00 | 0.00 |
| ECR stored 5.68 GB conservative allowance | 0.57 | 0.57 |
| CloudWatch ingest 1 GB + 7-day storage | 0.77 | 0.77 |
| Route53 zone + 25k ordinary queries | 0.51 | 0.51 |
| S3 state/versions/requests allowance | 0.05 | 0.05 |
| Interface endpoint / S3 Gateway endpoint / IAM / public ACM / standard SSM | 0.00 | 0.00 |
| **合計** | **77.91** | **41.55** |

## 単価の出典と注意

Public IPv4は2026-12-03に[AWS VPC料金](https://aws.amazon.com/vpc/pricing/)の0.005 USD/IP時を再確認しました。他サービスは既存の2026-12-01取得・東京Price List単価を引き継いでおり、今回全サービスの単価を再取得したものではありません。

[Fargate](https://aws.amazon.com/fargate/pricing/)、[ALB](https://aws.amazon.com/elasticloadbalancing/pricing/)、[RDS](https://aws.amazon.com/rds/postgresql/pricing/)、[ECR](https://aws.amazon.com/ecr/pricing/)、[CloudWatch](https://aws.amazon.com/cloudwatch/pricing/)、[S3](https://aws.amazon.com/s3/pricing/)、[Route 53](https://aws.amazon.com/route53/pricing/)を参照。再計算は `python3 scripts/infra/costs.py --year 2026 --month 12`。

インターネット送信料、RDS CPU credit超過、他AZ通信、復元用snapshotコピーの初期費用、想定超過のログ・LCU・ECR容量、税・為替・ドメイン更新・Vercel/GitHub有料枠は含みません。停止失敗による延長課金にも注意してください。バックアップ課金量は割当容量と一致せず増分量等で変動します。

## 実装前：直近月の実績

AWS Cost Explorerの `GetCostAndUsage`、2026-11-01〜2026-12-01、月次、サービス別 `UnblendedCost` を読み取りました。アカウント全体の値であり、東京のこのアプリだけに限定した値ではありません。取得時 `Estimated=true` なので未確定です。

| サービス | 2026年11月 USD |
|---|---:|
| ECR | 0.31184 |
| RDS（本体削除済み、バックアップ等） | 0.46706 |
| Route 53 | 0.51004 |
| S3 | 0.00012 |
| CloudWatch / KMS / Glue | 0.00000 |
| 税抜合計 | **1.28905** |
| Tax | 0.13000 |
| 税込合計 | **1.41905** |

この時点ではECSタスク0、RDS・ALB・NAT・Interface Endpointなしです。**復元して使える状態に戻すと、現在の停止状態に比べ料金は増えます。**
