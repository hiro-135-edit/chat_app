# 月額料金の試算（2026-12-02再計算、東京リージョン）

**Public NAT Gateway 1台を日次作成・削除する構成は月約65.61 USD、同じ構成の24時間稼働は約124.66 USDです。約59.05 USD（47.4%）削減する試算です。** 復元・構築を完了し、実機検証中です。現在の請求実績と常時稼働の仮定を混同しません。

第1段階のS3・IAM作成後に同じ単価・利用量で再計算し、合計は上記のままでした。新しいS3は表の0.05 USD予算枠に含みます。SSM Standard SecureStringを4個にした変更もこのモデルの基本料を増やしません。ALB・NAT・RDS本体を作成し、2026-12-02に同モデルを再計算しました。65.61 USDは実請求ではなく日次運用が正常に動いた場合の見積もりです。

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

## 再稼働後の前提

- 2026年12月は31日・744時間。日曜を除く27日を営業日とする。
- 公開07:00〜19:00、準備06:00〜07:00、停止処理10分/日を仮定。ECS/RDSは355.5時間/月で保守的に計算。
- ALB・NATは端数時間課金を考慮して14時間×27日=378時間。IPv4も同じ時間で多めに見積もる。
- Fargate Linux/x86_64、0.5 vCPU・1 GB・タスク1。RDS `db.t4g.micro` Single-AZ、gp3 20 GB、ECSと同じAZ 1a。
- Public NATはECSと同じAZに1台。EIPは1個。ALB用Public IPv4は最小2個を仮定。ALBのスケールで増える可能性がある。
- ALBは平均0.1 LCU、NAT処理10 GB/月、ログ取り込み1 GB/月、課金対象バックアップ20 GB、通常DNSクエリ25,000/月を仮定。
- ECRは33イメージのサイズ合計5.673 GiBを確認。共有レイヤーの重複を含むため、課金容量そのものではない。モデルは5.68 GBの余裕を取る。
- S3のState・過去バージョン・リクエストは月0.05 USDの予算枠。S3 Standard東京単価は0.025 USD/GB-monthから。
- 割引・無料利用枠を原則適用せず、オンデマンド税抜USDで比較。為替は仮定しない。

## サービス別比較

| サービス | 単価・仮定 | 同じNAT構成を24時間 | 日次稼働 |
|---|---|---:|---:|
| ECS Fargate | CPU 0.05056/vCPU時、メモリ0.00553/GB時 | 22.92 | 10.95 |
| RDS本体 | 0.025/時 | 18.60 | 8.89 |
| RDS gp3 | 0.138/GB月 × 20 GB | 2.76 | 2.76 |
| RDSバックアップ | 0.095/GB月 × 課金対象20 GB | 1.90 | 1.90 |
| ALB時間 | 0.0243/時 | 18.08 | 9.19 |
| ALB LCU | 0.008/LCU時、平均0.1 | 0.60 | 0.30 |
| ALB Public IPv4 2個 | 0.005/IP時 | 7.44 | 3.78 |
| Public NAT Gateway 1台 | 0.062/時 | 46.13 | 23.44 |
| NAT用Elastic IP 1個 | 0.005/IP時 | 3.72 | 1.89 |
| NATデータ処理 | 0.062/GB × 10 GB | 0.62 | 0.62 |
| ECR | 0.10/GB月、5.68 GB枠 | 0.57 | 0.57 |
| CloudWatch | 取り込み0.76/GB、保存0.033/GB月 | 0.77 | 0.77 |
| Route 53 | hosted zone 0.50 + 通常query枠0.01 | 0.51 | 0.51 |
| S3 State | 保存・version・リクエスト予算枠 | 0.05 | 0.05 |
| Interface Endpoint | 作成しない | 0 | 0 |
| S3 Gateway Endpoint・VPC・Subnet・SG・IAM | リソース本体の時間課金なし | 0 | 0 |
| ACM公開証明書・SSM Standard | この用途の保管基本料なし | 0 | 0 |
| **合計（丸め前から算出）** | | **124.66** | **65.61** |

料金表はAWS公式の東京リージョンPrice List JSONから取得しています：

- [Fargate](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/current/ap-northeast-1/index.json)
- [ALB](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/current/ap-northeast-1/index.json)
- [NAT Gateway](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonEC2/current/ap-northeast-1/index.json)
- [IPv4 / Interface Endpoint](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/current/ap-northeast-1/index.json)
- [RDS](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/current/ap-northeast-1/index.json)
- [ECR](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECR/current/ap-northeast-1/index.json)
- [CloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/current/ap-northeast-1/index.json)
- [S3](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonS3/current/ap-northeast-1/index.json)

[Route 53](https://aws.amazon.com/route53/pricing/)、[SSM Parameter Store](https://aws.amazon.com/systems-manager/pricing/)、[ACM](https://aws.amazon.com/certificate-manager/pricing/) の公式料金も参照してください。`current` URLは将来変わるため、この文書の取得日と単価を残しています。

## Interface Endpoint案との差

前案：4個×1 AZ×0.014 USD/時×378時間 + データ10 GB×0.01 = **21.27 USD**。

NAT案：0.062×378 + EIP 0.005×378 + データ10 GB×0.062 = **25.95 USD**。

**NAT案は月約4.68 USD高い**試算ですが、AWSサービスごとにEndpointを増やさず、一般の外部API通信も同じ出口にできます。日次EIP解放で送信元IPは毎日変わるため、外部サービス側のIP固定許可には使えません。Vercelからの受信は従来どおりAPI DNS→ALB経由で、NAT EIPを参照しません。

S3 Gateway Endpointにより、ECRイメージレイヤー取得などS3宛て通信はNATを迂回できます。一般の外部通信・ECR API・SSM・ログ等はNATを通ります。

## 含めていない料金と変動要因

- インターネット送信料、他AZ通信、RDS CPU credit超過、追加I/O、予想を超えるLCU・ログ・NAT転送量。
- 元スナップショットに加えて復元用コピーを保管する初回移行費。スナップショット実課金量は割当20 GBと一致せず、バックアップ無料枠・増分量によって変わる。
- 起動遅延・停止失敗・GitHub Actions障害による稼働延長。RDS起動が遅れて07:00に間に合わない可能性もある。
- ドメイン更新料、Vercelの有料プラン、GitHub Actionsの有料枠、税。GitHub公開repoの通常runner無料枠等は各契約による。
- ECRイメージの継続蓄積。未配信リリースを誤削除しないため自動expiryは入れていない。

停止が1日完全に失敗して24時間残った場合、余分な約11時間についてFargate・RDS・ALB・NAT・IPv4が課金されます。S3 lockだけではスケジューラー障害を防げません。

再計算：`python3 scripts/infra/costs.py --year 2026 --month 12`。月の日数・日曜数は自動計算します。単価と利用量の仮定はコードに明記しています。
