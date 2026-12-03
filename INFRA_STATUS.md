# AWSインフラ管理・運用の総合記録

実環境の最終確認：**2026年12月3日10時台（日本時間）**。対象：`chatapp`、AWS account `204681964164`、東京 `ap-northeast-1`。

本書に実施内容、確認結果、残作業、構成、料金、運用・復旧手順、Terraformの学習事項を集約しました。2026-12-03はNAT廃止とECS Public Subnet化のplanを確認してAWSへ反映しました。構成変更前の検証実績は履歴として区別します。

## 要点

- **実施済み**：CloudFormation管理移管、S3への3 State移行、RDS復元、永続基盤構築、NAT廃止・ECS Public Subnet移行、SSM登録、コードのPush、定期運用の有効化。
- **実機検証済み**：DB接続・データ・スキーマ、本番ログイン・CRUD、HTTPS／Vercel通信、Actionsからの起動・停止、停止中／夜間デプロイ。
- **移行時の状態**：NAT・EIP・旧default routeは0件。ECSのPublic IP設定・SG制限を反映し、ALBのみのruntimeで起動検証中。
- **未確認**：scheduleイベント自体の自動実行、定期起動、日曜の実時刻運用。手動Actions成功と定期自動実行成功は区別します。
- **制約・省略**：永続基盤のCI applyは無効。OAuth本人ログイン／旧Google Secret失効確認はユーザー指定で省略。Git履歴書き換えは未実施。
- **費用目安**：日次運用41.55 USD／月（旧NAT構成65.61 USDから24.06 USD削減）、同じ新構成の常時稼働77.91 USD／月（税抜概算）。

## 2026-12-03 NAT廃止・Public Subnet移行

- **反映済み**：persistentは0作成・3更新・1ルール削除。ECSを`public_a`（AZ 1a）へ移し`assign_public_ip=true`。ECS自己SGからの443受信を削除し、ALB SG→ECS 80だけに限定。SSMの非機密network設定を更新、S3 Gatewayにpublic Route Tableを追加。
- **反映済み**：bootstrapは0作成・5 IAM policy更新・0削除。NAT/EIP/ルートのruntime操作権限と不要なNAT/EIP参照権限を除去。永続apply権限は維持。
- **コード修正済み**：`runtime/nat.tf`、初回NAT import変数、2段階EIP解放処理を削除。runtimeの許可資源はALB・Listener・Aliasだけ。Public IGW経路とECS network設定を起動時に照合し、停止時はECS ENIのPublic IP残存を検査。
- **実確認済み**：移行前NAT/EIP 0件、旧app Route Tableはlocal/S3のみ、blackholeなし。Stateは3キーを保持し、各Stateバックアップ・保存plan・実行ログをGit外`/private/tmp/chatapp-public-migration/`に権限600で保存。
- **ローカル検証済み**：fmt、3構成validate、Python37件、runtime mock4件。平日境界／日曜／夜間deploy不起動／再試行／network不一致／課金IPv4残存の検出を含む。
- **進行中**：新構成で起動・停止・再起動、ALB/HTTPS/Vercel通信、GitHub Actionsの実機検証。
- **変更しないもの**：x86_64、0.5 vCPU/1 GB、ALB、RDS Private配置・データ・原本snapshot、アプリ機能、月〜土06:00準備・07:00〜19:00公開・日曜停止。

実行した変更コマンド（保存planは今回専用で、今後再利用しない）：

```bash
terraform -chdir=terraform apply /private/tmp/chatapp-public-migration/persistent.tfplan
terraform -chdir=terraform/bootstrap apply /private/tmp/chatapp-public-migration/bootstrap.tfplan
python3 scripts/infra/control.py reconcile --execute
```

通常の永続plan検査は削除を拒否します。今回はユーザー指定の受信制限のため、対象ID `sgr-0d78e9acb0a3047b3` の自己443ルール削除だけを個別に照合して承認範囲内で実行し、恒久的な例外は追加していません。RDS/VPC等の削除・置換は0件です。

## 目次

1. [実施済み作業と移行経緯](#1-実施済み作業と移行経緯)
2. [最終確認した構成と稼働状態](#2-最終確認した構成と稼働状態)
3. [State・管理責任・削除防止](#3-state管理責任削除防止)
4. [スケジュールと起動停止の順序](#4-スケジュールと起動停止の順序)
5. [CI/CD・OIDC・実行記録](#5-cicdoidc実行記録)
6. [機密情報の交換と未対応事項](#6-機密情報の交換と未対応事項)
7. [検証結果](#7-検証結果)
8. [発生した問題と復旧](#8-発生した問題と復旧)
9. [残作業と完了判定](#9-残作業と完了判定)
10. [サービス別料金](#10-サービス別料金)
11. [運用・確認・復旧コマンド](#11-運用確認復旧コマンド)
12. [Terraformのファイル・構文・設計理由](#12-terraformのファイル構文設計理由)
13. [補足資料と記録の扱い](#13-補足資料と記録の扱い)

## 1. 実施済み作業と移行経緯

| 対象 | 実施内容・検証結果 |
|---|---|
| S3 State | bootstrap・persistent・runtimeを別キーで管理。公開禁止、SSE-S3、versioning、HTTPS強制、State／bucket削除拒否、`use_lockfile=true`。Lock作成・解除確認済み |
| CloudFormation | ClusterはRetain、Serviceは削除・更新を拒否する一時IAM role＋RetainResourcesで管理解除。両stack DELETE_COMPLETE、元ECS実体を保持してTerraformへimport |
| 永続基盤 | 36 import・9作成・5更新・削除／置換0のplanを反映。VPC・Subnet・SG・ECS・ECR・RDS・TG・ACM・S3 Gateway等を管理。反映後plan変更なし |
| RDS | 復元用コピー`chat-app-db-restore-pg17`からPostgreSQL 17.12を復元。private、db.t4g.micro、Single-AZ、gp3 20 GB、削除保護あり |
| 原本snapshot | `chat-app-db-snapshot`（2026-05-28、17.6）は変更せず保持。これより後のデータが戻ったという意味ではない |
| DB接続・スキーマ | private FargateからTLS接続成功。DB `postgres`、users 8・rooms 6・messages 38・identities 2。未適用migrationなし。読み取りのみの検査、検証タスク終了・定義解除済み |
| runtimeの履歴 | 12/2にNAT構成で構築・検証・停止。12/3にNATを廃止し、現在はALB・Listener2個・Aliasだけ |
| Endpoint | S3 Gatewayを永続化。Interface Endpoint 0 |
| 機密情報 | DB master password、Rails/JWT署名鍵を新規生成。SSM Standard SecureString 4個へ登録。BFF共有トークンはVercel現用と一致を維持。task definitionは秘密値のARNだけを参照 |
| GitHub | 実装の最新版`617e1eb`までmainへPush。アプリCI（run 46880357117）とECR公開／夜間release登録（run 46880357111）が成功。Vercelとの実通信も検証済み |
| Terraform CI | Linux checksumと必要な参照権限を修正。最新版のvalidate／plan成功（run 46880476263）。bootstrap・persistent・停止中runtimeのplanは変更なし |

RDSは初回gp3最適化を完了し、12/2夜には`stopped`を確認しました。最適化中の`storage-optimization`でも接続を検証しました。AWSが接続可能とする状態で、実接続も成功しました。起動判定にこの状態を追加し、ALBのDB接続ヘルスチェックで最終確認します。available状態からの停止・再起動も実機で確認済みです。

CloudFormationではCluster側のRetain変更は置換なしでした。一方、CREATE_FAILEDのService側の変更案は置換ありと判定されたため実行しませんでした。削除・更新を拒否する一時IAM roleを使ってDELETE_FAILEDを確認し、`RetainResources=ECSService`で管理情報だけを解除しました。2 stackはDELETE_COMPLETE、元ECSを保持してimportし、二重管理を解消。一時role／policyは削除済みです。

元snapshotは17.6のまま保持し、復元用コピーだけ17.12へ更新しました。復元後にDB passwordを交換。既存データの確認で未適用migrationがなかったため、migrationは実行していません。

## 2. 最終確認した構成と稼働状態

| 対象 | 構成・最終状態 |
|---|---|
| フロント | Next.js／TypeScript、Vercel。`https://chatroomblog.com` |
| バックエンド | Rails＋Nginx、Docker、ECS/Fargate、Linux x86_64、0.5 vCPU／1 GB |
| ECS | Cluster `chatapp-ecs`、Service `nginx-task-service-vsvl6nbk`。ACTIVE、desired/running/pending=0、ALB接続なし |
| リリース | 稼働検証したserviceは`chatapp:4`。夜間に`chatapp:5`を登録しても0タスクを維持し、次回起動用に保存 |
| RDS | `chat-app-db`、PostgreSQL 17.12、db.t4g.micro、gp3 20 GB、Single-AZ、private、stopped |
| データ | DB名`postgres`。復元確認時users 8、rooms 6、messages 38、identities 2、TLS接続成功 |
| API | `https://api.chatroomblog.com`。稼働時Alias→ALB→Nginx→Rails→RDS。停止時はAliasとALBを削除 |
| 外向き通信 | ECS Public Subnet（AZ 1a）→自動Public IP→Internet Gateway。NAT/EIP不要 |
| S3通信 | 無料のS3 Gateway Endpointをpublicと旧app Route Tableで永続保持。Interface Endpointは作成しない |
| 維持対象 | VPC／Subnet／SG／ECSサービス／ECR／RDS／Target Group／ACM／Vercel向けDNS／snapshot／S3 State |

RDSは非公開のままです。ECSのPublic IPは外向き通信のために使い、受信はALB SGからのみ許可します。ALBはタスクのprivate IPへ転送します。Vercel接続先は従来のAPI DNSのままです。

## 3. State・管理責任・削除防止

S3 bucket：`chatapp-tfstate-204681964164-ap-northeast-1`。

| キー | 管理対象 |
|---|---|
| `bootstrap/terraform.tfstate` | State用S3、OIDC、CI用IAM。20 managed instances |
| `persistent/terraform.tfstate` | VPC、Subnet、SG、RDS、ECS、ECR、TG、ACM、S3 Gatewayなど |
| `runtime/terraform.tfstate` | ALB、Listener 2個、API Alias。稼働時4 instances |

ECS希望数・task definition・ALB接続は運用処理に任せ、永続Terraformの`ignore_changes`で競合を防ぎます。IGWとS3経路は永続管理し、日次削除しません。日次処理は`destroy`ではなく、runtimeの`enabled=false`のplanを確認・反映します。

移行前Stateは`.infra-local/backups/`にGit除外・権限600で保持。移行時にlineage／serialが変わりましたが、それ以外の内容は一致しました。詳細・旧番号・復旧方針：[PHASE1_APPROVAL.md](terraform/PHASE1_APPROVAL.md)。旧planを再利用しないでください。

StateはAWSリソースID等を記録する管理台帳です。S3のBlock Public Access、SSE-S3、versioning、HTTPS強制、bucket／State本体・過去versionの削除拒否を設定。`use_lockfile=true`はS3の`.tflock`で同時更新を防ぎ、DynamoDBは使いません。Lockファイルだけは解除時に削除できます。

bootstrapはS3とIAM、persistentは永続基盤、runtimeは日次資源を管理します。CI roleは`chatapp-plan`／`chatapp-apply`／`chatapp-runtime`／`chatapp-deploy`に分離。runtime roleに永続資源の削除権限を与えず、plan検査でも永続側の削除・置換を拒否します。RDSにはAWSの削除保護、VPC等にはTerraformの`prevent_destroy`も設定しています。

State移行前バックアップは`.infra-local/backups/`、初回VPC Stateは`.infra-local/backups/terraform-before-20261201.tfstate`。Git除外・権限600で保持しています。State JSONの手編集や強制上書きは行っていません。

## 4. スケジュールと起動停止の順序

- 月〜土06:00：RDS開始、runtime作成、依存関係とDB接続を待ち、ECS起動。
- 07:00〜19:00：API公開。Rails側でも時刻を判定。
- 19:00／日曜日：ECSタスクの実停止→ALB接続解除→runtime削除→RDS停止。タスクの自動Public IPも解放。
- 20分間隔の再確認は現在時刻から判断し、遅延した朝のイベントで夜間起動しない。
- アプリdeployは希望数を変更せず、停止中は次回用releaseだけ保存。

GitHub実行遅延やAWSの起動・停止時間により、07:00の準備完了や19:00ちょうどの削除完了は保証できません。停止中もDB storage・snapshot・ECR・DNS・State等の費用は残ります。

起動は、登録済みreleaseを確認→RDS起動要求→runtimeのplan検査・apply→ALB active／Public IGW route active／ECS network一致／RDS接続可能を待機→ECSへTarget Groupと最新task definitionを設定→希望数1→rollout COMPLETED／Target Group healthyを確認します。`/health/ready`では実DB接続を検査します。

停止は、希望数0→実タスクSTOPPED待機→ALB接続解除→runtime削除→ALBとECS Public IP残存検査→RDS stopped待機、の順です。実タスクが残ればALB削除に進みません。NAT/EIPの2段階処理と初回import変数は廃止しました。

GitHubのUTC cronは朝`0 21 * * 0-5`、夜`0 10 * * 1-6`、再確認`7,27,47 * * * *`。Railsも日本時間で制限し、06時台はヘルスチェックを除くアプリ要求を503にします。日曜は終日停止です。

## 5. CI/CD・OIDC・実行記録

| 設定・workflow | 役割・最終確認値 |
|---|---|
| `INFRA_AUTOMATION_ENABLED` | true。アプリ公開・手動運用を許可 |
| `INFRA_SCHEDULE_ENABLED` | true。定期イベントを許可。workflow状態active、default branch main |
| `INFRA_APPLY_ENABLED` | false。永続基盤のCI applyは無効 |
| `.github/workflows/ci.yml` | frontend／backendのテスト |
| `.github/workflows/deploy-ecs.yml` | ECRへbuild/push、digest固定、SSMへrelease登録。desired_countは変更しない |
| `.github/workflows/infra-schedule.yml` | JST時刻に応じて準備・稼働・停止を制御 |
| `.github/workflows/terraform.yml` | fmt／validate／test／persistent plan。applyには別のEnvironmentレビューが必要 |

AWS認証はOIDC（GitHubの実行情報を使う一時認証）。長期AWSキーをGitHubへ追加していません。本番変更jobは共通concurrency `chatapp-production`で直列化し、S3 Lockと併用します。古いbuildが新しいreleaseを上書きしない順序検査もあります。停止中・夜間のdeployはreleaseだけ登録し、ECSを起動しません。

`infra-production` Environmentはmain限定・レビュー必須・自己承認禁止です。本人開始のapplyを本人だけで承認できないため、永続基盤のCI applyは未有効化。アプリdeployと日次runtimeはこのEnvironmentを使いません。

| 証拠 | 結果 |
|---|---|
| [46826405614](https://github.com/hiro-135-edit/chat_app/actions/runs/46826405614) | Actions起動。EIP参照権限修正後のattempt 2成功、新ALB／NAT／EIP／Alias、HTTPS 200 |
| [46829005718](https://github.com/hiro-135-edit/chat_app/actions/runs/46829005718) | 停止。NAT削除後のEIP解放で失敗したが、再planによるattempt 2成功 |
| [46825503286](https://github.com/hiro-135-edit/chat_app/actions/runs/46825503286) | ALBなしのdeploy成功。chatapp:3登録、serviceはchatapp:2・0タスクを維持 |
| [46880357111](https://github.com/hiro-135-edit/chat_app/actions/runs/46880357111) | 実時刻の夜間deploy成功。chatapp:5登録、serviceはchatapp:4・0タスクを維持 |
| [46880470533](https://github.com/hiro-135-edit/chat_app/actions/runs/46880470533) | 修正後の夜間reconcile成功、資源を再作成しないことを確認 |
| [46880476263](https://github.com/hiro-135-edit/chat_app/actions/runs/46880476263) | Terraform validate／plan成功、No changes、plan guard成功 |
| [46881891032](https://github.com/hiro-135-edit/chat_app/actions/runs/46881891032) | 文書更新37aad4e時点のCI成功 |

機能修正は`617e1eb`、その後の記録更新は`7a69b60`／`37aad4e`までPush済みでした。本書の今回の集約作業とは区別します。旧READMEのユーザー変更も取り込んでいます。

## 6. 機密情報の交換と未対応事項

- 履歴のAWSキーは現存IAMキー2個と不一致、rootアクセスキー数も0。現在のアカウントのキー一覧に残存しないことを確認。最終利用履歴は権限不足で未確認。
- 旧Google Secret、旧開発DB password、旧開発TLS秘密鍵は履歴に残存。開発DBは別コンテナから新passwordの成功・旧passwordの拒否を検証し、volumeを保持。TLS鍵・証明書も新規発行。Google側の失効状態はご指定で未確認です。
- Vercel productionのOAuth／NextAuth／BFF値は調査した履歴と不一致。全経路での非漏えいを保証するものではありません。
- GitHub Secret名の一覧は`AWS_GITHUB_ACTIONS_ROLE_ARN`のみ。値の取得は行っていません。AWS認証はOIDCで成功。既存Codecov checkも成功。
- `db/.env.db`・`nginx/certs/key.pem`のGit追跡解除はPush済み。過去のblobは残ります。force pushは行っていません。
- 値はコード・plan・チャットに出さず、SSMとGit除外・権限600の入力を使用。適用済みの一時秘密値ファイルは削除しました。現用値はSSMに保管しています。

詳細：[CREDENTIAL_ROTATION.md](terraform/CREDENTIAL_ROTATION.md)、[SECURITY.md](terraform/SECURITY.md)。

SSM Standard SecureStringの`/chatapp/secrets/`配下には`DATABASE_URL`、`SECRET_KEY_BASE`、`BFF_SHARED_TOKEN`、`DEVISE_JWT_SECRET_KEY`を保存。DB master passwordとRails／JWT鍵を新規生成し、BFF共有トークンはVercel現用との一致を維持しました。タスク定義には値でなくARNを記載します。

Vercel productionは`BACKEND_API_URL=https://api.chatroomblog.com`、`NEXTAUTH_URL=https://chatroomblog.com`とOAuth／NextAuth／BFF設定を保持。`NEXT_PUBLIC_`へ秘密値を渡しません。開発TLSの証明書もGit追跡から外しています。

今後交換する際は「新値を準備→使用先を更新→実通信・認証を検証→旧値を失効」の順で進めます。BFFはVercelとECSの両方を揃え、DBはDB内のpasswordとSSM接続URLを揃えます。履歴削除だけでは漏れた値は無効になりません。Googleの旧Secretは失効済みと断定できません。

## 7. 検証結果

| 範囲 | 確認結果 |
|---|---|
| Terraform | 3構成fmt／validate、runtime mock 6件成功。persistent反映後plan変更なし。GitHub validate／plan成功 |
| Python運用処理 | 37件成功。時間境界、依存関係、実タスク停止待ち、夜間deploy、部分失敗、秘密値の扱いなど |
| バックエンド | 135 examples成功。GitHub backend CI成功 |
| フロントエンド | 191 tests・TypeScript・lint・build成功。GitHub frontend CI成功 |
| ローカル本番構成 | Rails／Nginx＋一時DBでready 200、時間外API 503、nginx構文成功 |
| AWS実機 | DB・TLS・データ／schema・ECS／ALB・HTTPS・Vercelログイン／CRUD・稼働中／停止中／実時刻の夜間deploy・Actions起動／停止成功。修正後の連続停止と初回定期起動は次回確認 |

ローカルの時刻差し替えテストは、実際の日曜・夜間の運用観測とは区別します。

Vercel経由で新規登録、メール／passwordログイン、ルーム作成・参照・削除、メッセージ作成・参照・更新・削除を確認。未ログインのルーム詳細・作成は401でした。作成した検証用ユーザー・データは削除済みです。Google/Xは認証画面へのredirectまで確認し、本人ログインは省略しています。

## 8. 発生した問題と復旧

| 問題 | 原因・対応・確認 |
|---|---|
| CFN Serviceの移管案が置換になる | そのchange setを実行せず、削除拒否のIAM role＋RetainResourcesで実体を保持 |
| Linux CIのProvider検証失敗 | 公式署名付きLinux／Mac配布物でlockのchecksumを追加。検証を無効化せず解決 |
| persistent planが権限不足 | `ec2:DescribePrefixLists`と`ssm:DescribeParameters`をplan／applyの参照policyだけへ追加 |
| runtime EIP作成後の参照失敗 | CloudTrail／IAM simulationで`ec2:DescribeAddressesAttribute`不足を確認しruntimeの参照policyへ追加。再試行で起動成功 |
| RDSがstorage-optimization | 接続可能な状態として起動・deploy判定に追加し、実TLS接続とreadyで確認。最適化完了後の停止・再起動も成功 |
| EIP解放失敗 | 下記。NAT削除後に新しいplanを作る2段階へ修正。広範囲のDisassociateAddress権限は追加していない |

AWS ProviderがNAT削除前のEIP接続IDで解除APIを呼ぶ問題を実機で確認しました。EIP 1個が残ったため、最新plan（EIP 1削除、接続IDなし）でActionsを再実行し、解放を確認しました。RDS・ECSは停止したままでした。

旧構成では「NAT等を削除しEIPを一時保持 → 新しいplanでEIPを解放」の2段階に修正しました。12/3のNAT廃止でこの処理は不要になりました。停止済み・途中失敗・外部削除時にEIPを再作成しないテストを追加しました。旧NAT構成の連続停止追加試験は廃止により対象外です。夜間に検証目的でアプリやNATを再作成しません。

EIP 1個が約5時間残存した分の追加料金は概算0.03 USD程度（税抜・請求未確定）。最終確認時は解放済みです。適用済みの一時秘密値入力、検証タスク、一時コンテナ／network、CFN用一時IAM roleは後片付け済みです。

## 9. 残作業と完了判定

| 区分 | 残る項目・確認方法 |
|---|---|
| 未観測 | `schedule`イベントによる実行。workflow active／変数true／手動Actions成功と区別し、Actionsのeventと結果を確認 |
| 未観測 | 12月3日10時時点でもschedule実行なし・停止状態。定期イベント発火の原因確認が必要。手動の起動成功と混同しない |
| 未観測 | 日曜実時刻の終日停止。ローカルの曜日・時刻境界テストは成功 |
| 未有効化 | 永続基盤のCI apply。必須レビュー・自己承認禁止を維持した運用を決める必要あり |
| 指定により省略 | Google/X本人ログイン、旧Google OAuth Secretの失効確認 |
| 未実施 | Git履歴の書き換え／force push。交換済みの旧値も過去blobには残る |

初回の定期処理を実測するまでは「全完了」「自動運用を実証済み」とは扱いません。問題時は次節の再確認・復旧手順で対処し、元snapshotや永続基盤の削除で回避しません。

## 10. サービス別料金

**NAT廃止・ECS Public IP構成は月約41.55 USD。従来の日次NAT構成65.61 USDから約24.06 USD（36.7%）削減します。** 同じ新構成の24時間稼働は77.91 USDです。請求実績ではなく税抜・割引なしの概算です。

### 前提と変更差分

- 2026年12月は31日・日曜以外27日。06:00準備、07:00〜19:00公開、停止10分。ECS/RDSは355.5時間、ALBとIPv4は端数を多めに取り378時間で計算。
- Fargate Linux/x86_64、0.5 vCPU・1 GB・1タスクを維持。Public SubnetのAZ 1aでPublic IPv4を自動割り当て。停止するとタスクのIPも解放され、EIPは予約しない。
- RDSはPrivate Subnet、db.t4g.micro Single-AZ、gp3 20 GB。ECSと同AZなので通常のDB通信はAZをまたがない。
- NAT時間23.436 USD、NAT EIP1.89 USD、NAT処理10 GBの0.62 USDを削除し、ECS IPv4の1.89 USDを追加。差額24.056 USD。
- ALB用IPv4は最小2個。スケール時やECSデプロイのタスク重複期間はIPv4等が増える。
- ALB平均0.1 LCU、ログ1 GB/月、課金対象バックアップ20 GB、ECR5.68 GB、通常DNS25,000クエリ、S3 State関連0.05 USDを仮定。
- 無料S3 Gateway EndpointはPublic Route Tableにも関連付け、S3向け経路を維持。Interface Endpointは作成しない。

### サービス別見積もり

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

### 単価の出典と注意

Public IPv4は2026-12-03に[AWS VPC料金](https://aws.amazon.com/vpc/pricing/)の0.005 USD/IP時を再確認しました。他サービスは既存の2026-12-01取得・東京Price List単価を引き継いでおり、今回全サービスの単価を再取得したものではありません。

[Fargate](https://aws.amazon.com/fargate/pricing/)、[ALB](https://aws.amazon.com/elasticloadbalancing/pricing/)、[RDS](https://aws.amazon.com/rds/postgresql/pricing/)、[ECR](https://aws.amazon.com/ecr/pricing/)、[CloudWatch](https://aws.amazon.com/cloudwatch/pricing/)、[S3](https://aws.amazon.com/s3/pricing/)、[Route 53](https://aws.amazon.com/route53/pricing/)を参照。再計算は `python3 scripts/infra/costs.py --year 2026 --month 12`。

インターネット送信料、RDS CPU credit超過、他AZ通信、復元用snapshotコピーの初期費用、想定超過のログ・LCU・ECR容量、税・為替・ドメイン更新・Vercel/GitHub有料枠は含みません。停止失敗による延長課金にも注意してください。バックアップ課金量は割当容量と一致せず増分量等で変動します。

### 実装前：直近月の実績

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


## 11. 運用・確認・復旧コマンド

プロジェクト直下で実行します。AWS CLIの対象account／region、Terraform 1.17.2、GitHub CLI認証を確認してください。以下は手順の記録であり、この文書整理で実行した操作ではありません。

### 読み取り・構文検証

```bash
aws sts get-caller-identity
python3 scripts/infra/control.py status
terraform fmt -check -recursive terraform
terraform -chdir=terraform validate
terraform -chdir=terraform/bootstrap validate
terraform -chdir=terraform/runtime validate
python3 -m unittest discover -s scripts/infra/tests -p 'test_*.py'
terraform -chdir=terraform/runtime test
# mock_providerのテストであり、本番AWSのapplyではない

gh run list --repo hiro-135-edit/chat_app --workflow infra-schedule.yml
gh run list --repo hiro-135-edit/chat_app --workflow infra-schedule.yml --event schedule
gh variable list --repo hiro-135-edit/chat_app
```

### 永続基盤のplanと変更

```bash
terraform -chdir=terraform plan -input=false   -var=restore_snapshot_identifier=chat-app-db-restore-pg17   -out=review.tfplan
terraform -chdir=terraform show -json review.tfplan   | python3 scripts/infra/check_plan.py persistent
# 対象・影響を確認した承認済みplanだけを適用する場合
python3 scripts/infra/preflight.py
terraform -chdir=terraform apply review.tfplan
```

保存したplanは秘密値を含み得るためGitへ入れず、必要時に作り直します。State移行は完了済みなので`init -migrate-state`を日常運用で繰り返しません。既存backendのない新checkoutでは、各ディレクトリのbackend雛形と現用S3キーを照合して`terraform init`します。

### 日次処理・アプリ配信（AWS変更を伴う）

```bash
# 推奨：共通concurrencyで直列化されるGitHub Actionsを使う
gh workflow run infra-schedule.yml --repo hiro-135-edit/chat_app   --ref main -f operation=reconcile
gh workflow run infra-schedule.yml --repo hiro-135-edit/chat_app   --ref main -f operation=stop
gh workflow run deploy-ecs.yml --repo hiro-135-edit/chat_app --ref main

# ローカルから実行する場合は、競合するActionsがないことを先に確認
python3 scripts/infra/control.py reconcile --execute
python3 scripts/infra/control.py stop --execute
```

`reconcile`は現在の日本時間から稼働／停止を判断します。夜間起動のoverrideはありません。runtimeのplan表示・対象検査・apply・起動停止待ちは制御スクリプトが行います。ローカル実行はGitHubのconcurrencyには入らないため、同時に実行しないでください。

### 途中失敗・停止漏れからの復旧

1. Actionsログ、`control.py status`、AWSの実状態を読み取り、最後に成功した段階を確認。
2. ECSが0タスクか、ALB接続が外れているか、ALB／ECS Public IPが残っているか、RDS状態を確認。
3. 原因を修正して、最新Stateから`reconcile`または`stop`を再実行。タスクENIが残る場合は停止状態とAWSの解放待ちを確認する。
4. Stateにないタグ付き資源は、対象IDを確認して個別にimport／整理する。Stateの手編集、無差別削除、永続側destroyはしない。
5. ECS 0・RDS stopped・ALB/Alias/ECS Public IPなし（NAT/EIPなし、public IGW経路は維持）、Gateway・原本snapshot・S3 State保持まで確認し、ログと本書へ記録。

緊急時に`INFRA_SCHEDULE_ENABLED=false`へ変更すると定期イベントだけ停止します。これはAWS資源を停止する操作ではないため、必要なら別途手動stopを実行します。復旧後にtrueへ戻し、GitHub側workflowもactiveか確認します。

## 12. Terraformのファイル・構文・設計理由

Terraformは「望ましい構成」を宣言し、StateとAWS実物を照合してplanを作ります。コード保存だけではAWSは変わらず、applyで反映します。同じディレクトリの.tfはまとめて読み込まれ、ファイル名順ではなく参照関係から作成順序を決定します。

### ファイルの役割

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
| `runtime/main.tf`・`alb.tf`・`dns.tf` | 日次で作成・削除するALB、Listener、Alias |
| `backend.tf` / `backend.hcl.example` | S3保存先とLockの指定。初回移行済み。`.example`のbackend宣言は移行用の雛形 |
| `.terraform.lock.hcl` | Providerのバージョンとチェックサム。Gitへ登録するファイル |
| `../scripts/infra/control.py` | 時刻・起動準備・停止待ち・デプロイ順序の制御。Terraform単独では表しにくい稼働状態を確認する |

`.tf`ファイルは同じディレクトリ内で一つの設定として読み込まれます。ファイル名の順番でリソースを作るのではなく、値の参照から依存関係が決まります。

### 構文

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
| `toset` / `concat` / `try` | 重複のない集合、配列の連結、値がない場合の代替。IAM共通権限を`concat`で連結する |
| `"${...}"` | 文字列内へ値を埋め込む。アカウントIDやS3キーをARNに組み立てる |
| `jsonencode` | HCLの設定をJSONへ変換。IAM・S3 policyやSSMの非機密設定を生成 |
| `import` | 既存AWS IDをresourceアドレスへ対応付ける。planで確認し、applyで取り込みを確定 |
| `output` | 管理対象のID等を外へ渡す。秘密値は出力しない |
| `lifecycle { prevent_destroy = true }` | 削除・置換を拒否する。resourceブロック自体を消すと保護もなくなるため、IAMやplan検査を併用 |
| `ignore_changes` | 他の処理が管理する属性を、通常のTerraform更新から除外する |

ListenerはALBのARNを参照するためALBの後に作成され、削除は逆順です。`count = var.enabled ? 1 : 0`で日次資源の有無を制御します。別StateのECS停止やRDS状態はPythonで待機します。ECS networkはTerraformだけが管理し、日次スクリプトは設定を検査します。

`sensitive=true`は表示を隠す指定で、Stateに秘密値を保存しない保証ではありません。本構成は値そのものをTerraformへ渡さず、SSM SecureString→ECSの参照で扱います。`prevent_destroy`もresourceブロック自体を削除すると効かないため、IAM・AWS削除保護・plan検査を重ねています。

`init`はProvider／backend初期化、`plan`は差分作成、`apply`は反映、`import`は既存IDの管理への取り込みです。`ignore_changes`はECSの希望数・task definition・ALB接続・health check猶予など別処理が管理する属性をTerraformに戻させないために使います。

### Providerの固定とOS差

Terraform 1.17.2、AWS Provider 6.74.0を固定。`.terraform.lock.hcl`はGitへ登録し、Mac／Linux両方の公式署名付き配布物のchecksumを保持します。追加時のコマンドは各構成で`terraform providers lock -platform=linux_amd64 -platform=darwin_arm64`。State／plan／ローカル秘密値はGit除外です。

## 13. 補足資料と記録の扱い

本書は全体を把握するための統合版です。既存の詳細資料は根拠・過去の計画として保持します。古い資料の「承認前」「未実施」は当時の記録であり、本書の確認日時・区分と混同しないでください。

- [LEARNING_GUIDE.md](terraform/LEARNING_GUIDE.md)：構文・設計の詳細と公式仕様へのリンク。
- [COSTS.md](terraform/COSTS.md)：料金の取得元と計算前提。
- [VERIFICATION.md](terraform/VERIFICATION.md)：検証記録と受入チェック。
- [PHASE1_APPROVAL.md](terraform/PHASE1_APPROVAL.md)：State移行前後の照合・lineage等の証跡。
- [PHASE2_CLOUDFORMATION.md](terraform/PHASE2_CLOUDFORMATION.md)：管理移管の判断と手順。
- [CREDENTIAL_ROTATION.md](terraform/CREDENTIAL_ROTATION.md)／[SECURITY.md](terraform/SECURITY.md)：機密情報の調査範囲と交換手順。
- [ROLLOUT.md](terraform/ROLLOUT.md)：初回反映前の計画。完了した移行・初回登録を再実行する手順ではありません。

作業はユーザーの包括承認と管理解除の明示承認に基づいて実施。元snapshot・VPC・RDS・Stateを保護し、無関係なエディター設定・coverage・README_2.md等の差分はコミット対象から外しました。秘密値やそのハッシュを本書へ掲載していません。
