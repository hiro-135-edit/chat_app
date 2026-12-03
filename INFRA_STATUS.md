# AWSインフラの実施状況・運用記録

最終更新：2026-12-03 15時台（日本時間）。AWS：東京 `ap-northeast-1`、account `204681964164`。

## 要点

- **反映済み**：NAT Gatewayを廃止し、ECS FargateをPublic Subnet＋自動Public IPへ変更。RDSはPrivate Subnetのまま。
- **検証済み**：新構成での起動、ALB healthy、HTTPS、Vercel経由の登録・ログイン・CRUD、ALB以外からの直接受信拒否。Actionsで全停止、Public IP解放、停止中deployによるタスク0維持も成功。
- **再起動成功・稼働中**：Actionsで`chatapp:6`の起動完了。ECS desired/running=1・pending0、RDS available、ALB healthy。HTTPS・Vercel・ログインCRUD・直接受信拒否を再確認。
- **定期実行設定**：有効に復帰済み。月〜土06:00準備、07:00〜19:00 API公開、19:00停止、日曜終日停止。実際のscheduleイベント発火はまだ確認していない。
- **料金**：月約41.55 USD。従来の日次NAT構成65.61 USDから約24.06 USD（36.7%）削減する概算。税・変動費等を除く。

旧ドキュメントを整理したcommit `2189eef`の削除は維持し、本書へ現行構成・検証結果・料金・必要な学習事項を集約しました。以下の過去実績と今回の再確認を区別します。

## 現行構成と責任分担

| 対象 | 設定・管理方法 |
|---|---|
| VPC | `vpc-0f6301c1d3dfefc55`、既存IDとStateを維持 |
| ECS | `chatapp-ecs` / `nginx-task-service-vsvl6nbk`。Public Subnet `subnet-00d9fd2a1efb02674`（AZ 1a）、`assign_public_ip=true`。Linux x86_64、0.5 vCPU／1 GB、通常1タスク |
| ECS受信 | SG `sg-002e489c2f8bea80b` のTCP 80をALB SG `sg-02b4d092ecd8038af`からだけ許可。インターネット全体・自己SGからの受信許可なし。443／Rails 8000への直接受信も不可 |
| ALB | Public Subnet 2 AZ、HTTPS証明書ACM、HTTP→HTTPS転送。Target Groupは`ip`型でECSのprivate IPへ転送 |
| 外向き通信 | ECSの自動Public IP→既存Internet Gateway。ECR・SSM・ログ等への通信。固定EIPは予約しない |
| RDS | `chat-app-db`、PostgreSQL17.12、db.t4g.micro、Single-AZ、gp3 20 GB。Private Subnet、公開無効、削除保護あり。5432をECS SGからだけ許可 |
| S3 Gateway | 無料Gateway Endpointを永続保持。publicと旧app Route Tableに関連付け。Interface Endpointなし |
| 旧Private app Subnet | 削除せず保持。default routeなし。local/S3ルートを維持。NATルート・blackholeなし |
| Vercel | `https://chatroomblog.com`。APIは従来の`https://api.chatroomblog.com`。DNS→ALB経由を維持 |
| 秘密値 | SSM Standard SecureString `/chatapp/secrets/` のDATABASE_URL・SECRET_KEY_BASE・BFF_SHARED_TOKEN・DEVISE_JWT_SECRET_KEYをtask definitionからARN参照 |

Public IP付きでも、Security Groupが受信元を制限します。ALB→ECSとECS→RDSはprivate IPで通信し、RDSは公開しません。Subnet全体の`map_public_ip_on_launch`は変更せず、Fargateサービスだけで自動割り当てを指定しています。ECSとRDSは同じAZを維持し、ARM64化・ALB廃止・アプリ機能の変更はしていません。

ALB自身の自動管理IPv4は必要です。稼働中はALB用2個＋ECS用1個を見積もり、ローリング更新でタスクが重複する間は一時的に増えます。「NAT用EIP廃止」と「ALBのIPv4も不要」は異なります。

| StateのS3キー | 管理対象 |
|---|---|
| `bootstrap/terraform.tfstate` | State保存S3・OIDC・CI用IAM |
| `persistent/terraform.tfstate` | VPC・Subnet・IGW・SG・RDS・ECSサービス・ECR・TG・ACM・S3 Gateway等 |
| `runtime/terraform.tfstate` | ALB・Listener2個・API Aliasの4資源。停止中は0資源 |

現在は営業時間内なのでALBとECS Public IPが存在します。停止成功時には両方のIP解放を実証しました。夜間も同じ停止処理を使用します。

保存先は`chatapp-tfstate-204681964164-ap-northeast-1`。公開禁止・SSE-S3・versioning・HTTPS強制・削除拒否と`use_lockfile=true`を維持。DynamoDB不要。ECSのnetwork設定はTerraform、希望数とALB接続は運用処理、task definitionはアプリCIが担当し、`ignore_changes`で競合を防ぎます。

## 今回の変更・plan・apply

| 対象 | 確認したplanと結果 |
|---|---|
| persistent | **0作成・3更新・1削除**をapply済み。ECS network、SSM非機密設定、S3 GatewayのRoute Table関連付けを更新。削除は自己SGからの443受信ルール`sgr-0d78e9acb0a3047b3`のみ。VPC/RDS/ECS本体の削除・置換なし |
| bootstrap | **0作成・5 IAM policy更新・0削除**をapply済み。runtimeのNAT/EIP作成削除・タグ・NATルート操作権限、不要なNAT/EIP参照権限を削除。永続apply権限を維持 |
| runtime起動 | **4作成・更新0・削除0**。ALB・Listener2個・API Aliasのみ。NAT/EIP作成なし |
| runtime停止 | **0作成・0更新・4削除**。Actionsで成功、Stateも0資源。ECS/RDS本体は保持 |
| 反映後plan | bootstrap・persistentともNo changes。GitHubのOIDC planもNo changes |

移行前のNAT・NAT用EIP・旧NAT routeは既に削除済みで、Stateにも存在しませんでした。Stateから資源を無理に除外する操作は不要でした。`runtime/nat.tf`、`adopt_legacy_nat_route`、`retain_nat_eip`、2段階EIP解放処理を削除しました。runtimeのplan検査はNAT/EIP/routeを許可しません。

永続plan検査は通常削除を拒否します。今回だけ、指定された受信制限に必要な自己443ルールのID・ポートを保存planで個別照合して実行しました。恒久的な削除例外は追加していません。

既存Stateのバックアップ・保存plan・実行ログはGit外`/private/tmp/chatapp-public-migration/`へ権限600で保存しました。この一時領域はOSに消去される場合があります。現用Stateと版履歴はS3に維持しています。保存planは再利用せず、その都度作り直します。

## スケジュール・起動停止・CI/CD

- 月〜土06:00：最新release確認→RDS起動→runtime plan検査・apply→ALB active／Public IGW経路／ECS network一致／RDS接続可能を待つ→ALB接続とtask definitionを設定→ECS1→rollout COMPLETED・Target Group healthyを待つ。
- 07:00〜19:00：APIを公開。Railsも日本時間を判定し、06時台・19時以降・日曜は通常APIを制限。readinessはDB接続を検査する。
- 19:00・日曜：ECS0→実タスクSTOPPED待ち→ALB接続解除→runtime削除→ALB/ECS Public IP残存検査→RDS stopped待ち。タスクが止まらなければALB削除に進まない。
- 20分間隔で現在時刻から再判定。古い朝イベントが夜に届いても起動しない。失敗時は再実行で収束させる。
- アプリdeployは希望数を変更しない。停止中・営業時間外はSSMへ次回releaseを保存するだけ。
- Actionsは`chatapp-production`の共通concurrencyとS3 lockで競合を防ぐ。ローカル実行はActionsのconcurrencyに入らないため、同時に操作しない。

| GitHub設定 | 最終確認 |
|---|---|
| `INFRA_AUTOMATION_ENABLED` | true |
| `INFRA_SCHEDULE_ENABLED` | true（停止試験中のfalseから復帰済み） |
| `INFRA_APPLY_ENABLED` | false。永続基盤CI applyのレビュー要件を維持 |
| `infra-schedule.yml` | active、main。cronはUTC `0 21 * * 0-5`、`0 10 * * 1-6`、`7,27,47 * * * *` |

停止試験の途中で利用上限による自動承認審査エラーが発生し、エージェントからの追加操作が中断しました。開始済みActionsは独立して正常終了しました。15時台の再開時にRDS stopped・ECS0を確認し、定期設定を復帰しました。AWSリソース削除失敗による停止漏れではありません。

## 検証結果と証拠

| 区分 | 結果 |
|---|---|
| ローカル | Terraform fmt、3構成validate、Python37件、runtime mock4件成功。時刻境界・日曜・夜間deploy・二重停止・network不一致・Public IP残存検出を含む |
| アプリCI | [47010558488](https://github.com/hiro-135-edit/chat_app/actions/runs/47010558488)：Rails135件・frontend191件成功 |
| Terraform CI | [47010883332](https://github.com/hiro-135-edit/chat_app/actions/runs/47010883332)：validate／mock／OIDC plan成功。差分なし。applyは意図どおりskip |
| 初回起動 | Public Subnet・Public IP付きタスク、RDS available、ALB healthy。HTTPS `/health/ready`、Vercelトップ・BFF一覧200 |
| 受信制限 | 実タスクPublic IPへのTCP80/443/8000直接接続を拒否。AWS上のSGもALB→80だけであることを照合 |
| 本番機能 | Vercel経由で登録・認証session・パスワードログイン・ルーム／メッセージCRUD成功。検証ユーザー・データ削除済み。匿名の詳細参照／作成は401 |
| Vercel | commit `0135b26`のデプロイstatus success。API接続先や環境変数変更なし |
| 全停止 | [47011726081](https://github.com/hiro-135-edit/chat_app/actions/runs/47011726081)：成功。ALB・ECS Public IPv4・割当EIPなし、runtime0資源。RDS stopped、ECSサービスACTIVE・0・未接続を再確認 |
| 停止中deploy | [47011844059](https://github.com/hiro-135-edit/chat_app/actions/runs/47011844059)：ECR build/publish・SSM release保存成功。ログ`service stopped/detached`、ECS0維持。保存release6、service5のまま |
| 再起動 | [47050356456](https://github.com/hiro-135-edit/chat_app/actions/runs/47050356456)：成功。release6・ECS1・RDS available・ALB healthy。HTTPS/Vercel/ログインCRUDも再成功 |

同じ起動処理の再実行 [47051225218](https://github.com/hiro-135-edit/chat_app/actions/runs/47051225218) も成功。runtimeはNo changes／0作成・0更新・0削除で収束し、ECS1・RDS availableを維持しました。

今回の実装commitは`0135b26`、後続の資料整理commitは`2189eef`です。OAuthの本人ログインと旧Google OAuth Secret失効確認は、以前のユーザー指定で省略したままです。今回も完了扱いにはしていません。

## 料金の再計算

**日次41.55 USD／常時77.91 USD。旧日次NAT構成65.61 USDから24.06 USD削減。**

2026年12月31日・営業日27日、06:00準備＋12時間公開＋停止10分を仮定。ECS/RDS355.5時間、ALB・IPv4は端数を多めに取り378時間。タスク1、ALB平均0.1 LCU、バックアップ課金対象20 GB、ECR5.68 GB、ログ1 GB/月、DNS25,000クエリを仮定します。

NAT時間23.436 USD＋NAT EIP1.89 USD＋NAT処理10 GBの0.62 USDを取り除き、ECS IPv4 1.89 USDを追加しました。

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

Public IPv4の0.005 USD/時は[AWS VPC料金](https://aws.amazon.com/vpc/pricing/)を確認。他サービスは2026-12-01取得の東京単価を引き継ぎ、今回全単価を再取得したものではありません。再計算は `python3 scripts/infra/costs.py --year 2026 --month 12`。

税・為替・インターネット送信料・他AZ通信・RDS CPU credit超過・想定超過のログ/LCU/ECR・初回復元とsnapshotコピー・ドメイン更新・Vercel/GitHub有料枠は別です。ローリング更新の重複タスクや停止遅延でも増えます。停止中もDB storage・snapshot・ECR・DNS・Stateの料金は残ります。

## 過去に完了した基盤整備とセキュリティ

- CloudFormationの2 stackはECS実体をRetainして管理解除し、Terraformへimport。二重管理解消済み。一時保護roleも削除済み。
- VPCの既存Stateを維持し、S3へbootstrap/persistent/runtimeの3 Stateを移行。S3/State、VPC、RDS等の削除防止を導入。
- 12/3午後にも両snapshot availableを再確認。元snapshot `chat-app-db-snapshot`（2026-05-28、PostgreSQL17.6）を保持。復元用コピー`chat-app-db-restore-pg17`を17.12へ更新してRDS復元。元snapshot以降のデータを復元した意味ではない。
- 復元時にTLS接続、DB名postgres、users8・rooms6・messages38・identities2、未適用migrationなしを確認。今回の検証データは削除し、既存データを初期化していない。
- DB master password、Rails/JWT署名鍵等を交換してSSM登録。BFF共有値はVercel現用との一致を維持。旧AWSキー不在・root key0は以前の調査時点の確認。
- Gitから秘密値ファイルを除外したが、過去Git履歴の書き換えは未実施。旧Google Secretの失効は本人確認を省略しており不明。現用値と旧履歴値が異なることは確認済み。
- 長期AWSキーはCIに追加せずOIDCを使用。秘密値やStateを新commit・ログへ出していない。

## 残る確認・制約

- `schedule`イベントの実発火、19:00の定時停止、日曜実時刻の停止は未観測。設定有効・手動workflow成功・時刻境界テスト成功と区別する。
- GitHubの遅延やRDS起動時間があるため07:00の準備完了・19:00ちょうどの削除完了は保証しない。
- 永続CI applyは未有効化。Environmentの必須レビュー・自己承認禁止を緩めていない。
- OAuth本人操作と旧Google Secret失効確認はユーザー指定で省略。Git履歴の旧値は残るため、セキュリティ上の未確認事項として維持。

## 運用・復旧コマンド

```bash
# 読み取りのみ
python3 scripts/infra/control.py status
gh run list --repo hiro-135-edit/chat_app --workflow infra-schedule.yml
gh run list --repo hiro-135-edit/chat_app --event schedule

# ローカル検証
terraform fmt -check -recursive terraform
python3 -m unittest discover -s scripts/infra/tests -v
terraform -chdir=terraform/runtime test

# 承認済み日次処理：Actionsの共通concurrencyを使う
gh workflow run infra-schedule.yml --repo hiro-135-edit/chat_app --ref main -f operation=reconcile
gh workflow run infra-schedule.yml --repo hiro-135-edit/chat_app --ref main -f operation=stop

# アプリの配信。停止中は次回用release保存のみ
gh workflow run deploy-ecs.yml --repo hiro-135-edit/chat_app --ref main
```

Pythonは3.9以上が必要です。このMacでは`/opt/homebrew/bin/python3`を使用しました。backendの初期化が必要なら既存S3設定へ`terraform -chdir=terraform/runtime init -backend-config=backend.hcl.example -lockfile=readonly`を実行します。既存Stateを削除したり、`-migrate-state`を追加したりしません。

途中失敗時はActionsログとAWS実状態を確認して同じ`reconcile`を再実行します。停止時はECS実タスクSTOPPED・ALB未接続・ALB/Alias/Public IPなし・RDS stoppedまで確認します。Public Route TableのIGW/S3経路、元snapshot、永続基盤は保持します。`terraform destroy`・State手編集・無差別削除では復旧しません。

## ファイル・構文・設計理由

| ファイル | 役割 |
|---|---|
| `terraform/main.tf` / `variables.tf` | Terraform1.17.2・AWS Provider6.74.0、対象リージョン・アカウント・入力制約 |
| `vpc.tf` / `network.tf` | 既存VPC、Subnet、IGW、Route Table、S3 Gateway |
| `security_groups.tf` | SG本体と通信ルールを分け、ALB→ECS→RDSだけを許可 |
| `ecs.tf` / `rds.tf` | 永続サービス、TG、ログ、DB、削除防止。ECSのnetworkはここで管理 |
| `iam.tf` / `ecr.tf` / `dns.tf` | タスクIAM、イメージ保管、ACM・永続DNS |
| `imports.tf` / `outputs.tf` | 既存IDの取り込み、秘密値を含まないSSM設定の出力 |
| `bootstrap/` | S3・OIDC・CI用IAM。日次処理から権限を分離 |
| `runtime/main.tf` / `alb.tf` / `dns.tf` | 日次ALB・Listener・Aliasのみ |
| `scripts/infra/control.py` | 時刻判定、実状態待機、plan検査、起動停止、次回release登録 |
| `.github/workflows/` | アプリCI・配信、永続Terraform plan、日次運用を分離 |

`.tf`は同じディレクトリで一つの構成です。ファイル順ではなく、ListenerのALB ARN参照のような依存関係で作成順序が決まります。削除は逆順ですが、別StateのECS停止はPython側で待機します。

- `resource`：管理対象を宣言。`variable/type/validation`：入力の型と制約。`locals`：再利用する値。`output`：外へ渡す値。
- `for_each`：名前付き複数資源を管理。`count = var.enabled ? 1 : 0`：日次資源を作る／削除する条件式。
- `jsonencode`：IAM policyやSSM設定をJSONにする。`concat`：権限の配列を結合。
- `import`：既存IDをStateの管理アドレスに対応付ける。今回新たなimportは不要。
- `prevent_destroy`：削除・置換の計画を拒否。コード自体の削除で保護も消えるため、IAMやplan検査を併用。
- `ignore_changes`：他の処理が管理する希望数・task definition・ALB接続をTerraformが戻さないための指定。
- `use_lockfile=true`：S3のlock objectで同じStateの同時更新を防ぐ。複数StateやECSのCLI操作はActions concurrencyも必要。
- `init`：Provider/backend初期化、`fmt`：整形、`validate`：構文検証、`plan`：差分計画、`apply`：保存計画を反映。State・planはGitへ登録しない。

参考：[Fargateネットワーク](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/fargate-task-networking.html)、[外向き通信](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/networking-outbound.html)、[Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)。
