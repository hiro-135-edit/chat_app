# インフラ移行の現在地

更新：2026年12月1日（日本時間）。対象：`chatapp`／AWS account `204681964164`／東京 `ap-northeast-1`。

**第1段階のS3・IAM作成とState移行を、承認後に実施しました。アプリの復旧・日次自動運用はまだ始めていません。**

### 追加作業中（2026-12-02）

包括承認と2 stack管理解除の明示承認に基づき、復旧を進めています。

- **CloudFormation管理解除完了**：ClusterはRetain、ServiceはIAMで削除・更新を拒否した後にRetainResourcesで管理だけ解除。両stackはDELETE_COMPLETEで、ECSサービスは同じARN・ACTIVE・desired/running/pending=0を維持。preflight成功。
- **復元用snapshot準備完了**：`chat-app-db-restore-pg17`はavailable／PostgreSQL 17.12。原本`chat-app-db-snapshot`は17.6のまま保持。
- 永続基盤はS3 Stateから最新planを再確認し、36 import・9作成・5更新・削除／置換0の範囲でapplyを開始しています。RDSの接続・データ確認はまだです。
- GitHub CLIの認証を確認しました。本番Environmentは必須レビュー・自己承認禁止・main限定に設定。初回検証が終わるまで`INFRA_AUTOMATION_ENABLED=false`、`INFRA_APPLY_ENABLED=false`です。
- 本番向けRails/Nginxイメージのビルド成功。ローカルの一時PostgreSQLと組み合わせた`/health/ready=200`、営業時間外API=503、Nginx構文検査を確認。検証コンテナ／networkは削除済み。
- Docker build contextから`.infra-local`・State・plan・鍵を除外。Push対象66ファイルで秘密値検査の指摘なし。既存履歴の問題は別途記載しています。
- 一時IAM防護roleは管理移管後の後片付け対象です。日次運用では使用しません。


- 完了：State保存用S3、GitHub用IAM role 4個、既存OIDCのimport、bootstrap／既存VPC StateのS3移行、runtime backend初期化。
- 検証済み：移行後bootstrap planは変更なし。Stateの管理内容は移行前後で一致。S3保護とLock作成・解除を確認。
- 第2段階の準備：承認後にCloudFormation変更予定2個を作成。Clusterは置換なし、Serviceは置換ありと判定されたため、Service案は実行しません。
- 未実施：CloudFormation管理解除、RDS復元、秘密値交換・失効、ALB/NAT構築、Git履歴書き換え、Push、定期実行の有効化。
- バックエンドは停止したままです。ECS希望数／稼働数0、RDS本体・ALB・NATはありません。

## 実際のAWSとコードの準備状況

| 対象 | 実環境の状態 | 用意したコード・次の作業 |
|---|---|---|
| State用S3 | **作成済み**。公開禁止、SSE-S3、versioning、HTTPS強制、削除拒否 | 現用のState保存先。DynamoDBは追加しない |
| OIDC・CI用IAM | 既存OIDCをimport、新role 4個・policy 10個を作成 | GitHubからのOIDC実行試験は未実施。既存CI roleは変更なし |
| VPC・Subnet・SG | 既存を維持。persistent Stateの管理対象は引き続きVPC 1個 | 他の既存資源をimportし、削除済みDB Subnetを再作成予定 |
| ECS Cluster／Service | CloudFormationが管理。サービスACTIVE、タスク0 | ClusterのRetain案は置換なし。失敗中Serviceは置換判定のため、削除をIAMで拒否した管理解除案を準備 |
| RDS | **停止中の個体ではなく、本体がない状態** | コピーしたスナップショットからprivate／Single-AZへ復元予定 |
| 元スナップショット | `chat-app-db-snapshot`、2026-05-28、PostgreSQL 17.6。保持中 | 原本を変えず、復元用コピーだけ17.12へ更新する計画 |
| ALB・API Alias | なし | runtimeで毎朝作成し、新ALBへAliasを更新。夜に削除 |
| NAT・Elastic IP | なし。アプリ用ルートに削除済みNATへのblackholeが残存 | Public NAT 1台、EIP、ルートをruntimeで作成・削除。初回に既存ルートをimportして修復 |
| VPC Endpoint | なし | 無料のS3 Gateway Endpointを永続側で作成。Interface型は作成しない |
| ECR・ACM・Vercel向けDNS | 既存を維持 | import予定。Vercel向けapex／wwwのDNSは初回planで変更なし |
| GitHub Actions | 新workflowはローカルのみ | Push・Environment設定・有効化は別途承認後 |

blackholeは、削除された宛先を指して通信できないルートです。まだAWS上では修復していません。RDS PostgreSQL 17.12と`db.t4g.micro`の組み合わせは今回の読み取りで利用可能と確認しましたが、実行直前にも再確認します。

## 第1段階の実施結果とState

承認済みplanは**1 import・19作成・0更新・0削除**で、そのまま適用しました。作成対象はS3と関連設定、CI用role／policyです。アプリ・DB・既存ネットワークは変更していません。

| StateのS3キー | 現在の管理内容 | 状況 |
|---|---|---|
| `bootstrap/terraform.tfstate` | State用S3、OIDC、CI用IAM。20インスタンス | 移行・内容照合・差分なしplan確認済み |
| `persistent/terraform.tfstate` | `aws_vpc.main`とVPC一覧data | 移行・内容照合済み。追加importは未実施 |
| `runtime/terraform.tfstate` | ALB／Listener／NAT／EIP／ルート／API Aliasの予定 | backend初期化済み。Stateオブジェクトとリソースは未作成 |

すべて同じS3 bucket `chatapp-tfstate-204681964164-ap-northeast-1`内の別キーで、`use_lockfile = true`です。bootstrap／persistentのLock作成・削除はS3履歴で確認しました。State本体と過去versionの削除はbucket policyで拒否し、Lockだけは処理後に削除できます。

**State移行でlineage（識別番号）が変わりました。** 全項目を比較し、lineage／serial以外は同一と確認しています。Terraform 1.17.2の未作成S3 Stateへの保存経路と整合する結果でした。旧バックアップは保持し、S3を現用として今後のplanを新しく作成します。番号を戻す強制上書きは行っていません。原因調査・新旧番号・復旧時の方針は[PHASE1_APPROVAL.md](terraform/PHASE1_APPROVAL.md)に記録しました。

バックアップは`.infra-local/backups/phase1/`、作業前のVPC Stateは`.infra-local/backups/terraform-before-20261201.tfstate`に保存。Git除外・権限600です。移行前の保存済みplanや旧ローカルStateを現用として再利用しないでください。

## ローカルで実装したこと

| 項目 | 内容 |
|---|---|
| Terraform | リソースの役割ごとに分割。永続と日次のStateを分離し、重要リソースに削除防止を設定 |
| 管理の競合防止 | ECS希望数・タスク定義・ALB接続は運用処理が管理。永続Terraformは日次NATルートを上書きしない |
| 起動停止 | RDS／NAT／ALBの準備を待ってECS起動。停止時は実タスク停止→ALB接続解除→runtime削除→RDS停止 |
| アプリCI | イメージをdigestで固定。夜間は次回用タスク定義を登録し、希望数を増やさない |
| 時間制限 | Rails側でも07:00〜19:00以外のAPI利用を制限。DB接続を確認する`/health/ready`を追加 |
| 機密情報 | SSM SecureString 4個を参照する構成。本番JWT署名鍵を必須化。認証応答本文のログ出力を除去 |
| 初回SSM登録 | 権限600の承認済みJSONを検査し、既存値の上書きを拒否。旧タスクからの秘密値自動コピーを廃止 |
| Actions | OIDC、定期実行、共通concurrencyによる競合防止。まだGitHubへ反映していない |

予定時刻は日本時間で**月〜土06:00準備、07:00〜19:00 API公開、19:00停止開始、日曜終日停止**です。停止中もECSサービス・RDS本体・永続基盤・S3 Gateway Endpointは残し、ALB／NAT／EIP等は削除します。GitHubの実行遅延やAWS起動時間により、07:00の準備完了や19:00ちょうどの削除完了は保証できません。

## 機密情報の調査結果

ローカルから参照できるGit履歴88コミット・663 blobの調査に加え、現用候補の環境ファイル・保持中ECSタスク定義・Vercel productionを、値を表示せず照合しました。

- backendの旧Google OAuth Secret、開発DBパスワード、開発TLS秘密鍵は履歴の値と一致しています。
- 履歴のAWSキーはこのアカウントに属しますが、全IAMユーザーの現存キー2個に一致せず、追加確認でrootのアクセスキー数も0でした。現在の一覧に残存しないことは確認できましたが、最終利用履歴はAccessDeniedで未確認です。
- Vercel productionのOAuth／NextAuth／BFF等と、保持中ECSタスク定義の秘密値は、調査した履歴の値とは不一致でした。漏えいがないという保証ではありません。
- VercelのAPI URLと保持中ECS定義のBFF共有トークンの一致は確認済みです。実通信・OAuthログインは未検証です。
- GitHub Secretsの名前・更新日の確認は、現在のコネクターの対応範囲外で未完了です。

`db/.env.db`と`nginx/certs/key.pem`をGit追跡から外す変更はstage済みで、実ファイルはローカルに残しています。**交換・失効・履歴書き換え・Pushはしていません。** 切替順序と影響は[CREDENTIAL_ROTATION.md](terraform/CREDENTIAL_ROTATION.md)、調査範囲は[SECURITY.md](terraform/SECURITY.md)に記載しました。

## 検証済みと未検証

| 確認 | 結果 |
|---|---|
| Terraform fmt／validate | 3構成で成功 |
| runtime mock test | 4件成功。稼働→停止のplanも確認 |
| Python制御 | 22件成功。依存関係・実停止待ち・夜間デプロイ・再実行・異常系 |
| 初回SSM登録 | 8件成功。ファイル権限、DB宛先、上書き禁止、権限不足、部分失敗後の再実行、秘密値非表示。Python合計30件 |
| Rails全体 | 一時的なローカルPostgreSQLで**135 examples、0 failures**。検証用コンテナは削除済み |
| フロントエンド | Jest **191件成功**、TypeScript・本番build・`npm run lint`成功 |
| 本番JWT設定 | 未設定・短すぎる鍵で起動拒否、十分な長さの鍵で起動成功 |
| IAM policy | 検査可能な8 policyにAWS ValidatePolicyの指摘なし。実OIDC認証は未検証 |
| Actions構文 | actionlint未対応の`concurrency.queue`だけ限定除外し、残りの検査成功 |
| bootstrap反映 | 1 import・19作成完了、S3移行後planは変更なし |
| CloudFormation移管前チェック | ECS Cluster／Serviceの所有stack 2個を検出して適用を拒否 |
| CloudFormation変更予定 | 作成済み・未実行。ClusterはModify／Replacement=False、ServiceはModify／Replacement=True。Serviceの変更予定は実行しない |
| AWS実機でのアプリ動作 | **未実施**。RDS接続、ECS／ALB、HTTPS、Vercel、OAuth／CRUD、日次起動停止は復旧後に検証 |

ローカル試験やmockは、AWSの権限・通信・ALB着脱・起動時間の実証ではありません。Push後のCI、実時刻の夜間／日曜確認も残っています。詳細は[VERIFICATION.md](terraform/VERIFICATION.md)を参照してください。

## 料金

| 比較 | 税抜USD／月 |
|---|---:|
| 2026年11月のアカウント全体実績（未確定） | 1.29 |
| 同じNAT構成を常時稼働する仮定 | 124.66 |
| 日次稼働する仮定 | **65.61** |

12月の27営業日・06:00準備・停止処理時間・NAT処理10 GB等を仮定した概算で、常時稼働比59.05 USD削減です。前のInterface Endpoint 4個案より4.68 USD高くなります。停止中の現状から復旧すれば支出は増えます。今回作成したS3はモデルの月0.05 USD予算枠に含み、IAM/OIDCは固定料金を追加しません。サービス別内訳・公式単価・除外費用は[COSTS.md](terraform/COSTS.md)に記載しています。

## 次の承認対象と残作業

change set 2個の作成・確認は承認を受けて完了しました。Serviceは2026-03-23の作成時にECS起動の安定化に失敗し、CREATE_FAILEDのまま実体が残っています。今回の更新案は置換と判定されたため実行しません。

次の承認対象は[PHASE2_CLOUDFORMATION.md](terraform/PHASE2_CLOUDFORMATION.md)の**ClusterのRetain反映と、Serviceの読み取りだけを許可する一時IAM role 1個・policy 1個の作成／検査**です。stack削除・Service操作・Terraform importは含みません。一時roleで削除を拒否したうえで管理を外す案も同文書に記載していますが、削除操作の承認はまだ求めていません。

その後も次の順に、対象・影響・コマンド・最新planを提示して承認を得ます。

1. CloudFormation移管を完了し、二重管理を解消。
2. 元snapshotを保持してコピーを更新、永続基盤importとRDS復元。
3. DB接続・データ・スキーマ確認、秘密値切替、新アプリの準備。
4. 初回runtime構築とblackhole修復、実機で起動・停止・再起動・夜間デプロイを検証。
5. Push、GitHub側設定、CI確認、日次変更の継続実行を承認して自動運転を有効化。

Git最新コミットは`beaed6b`、今回の変更は未コミットです。既存の`.DS_Store`・エディター設定・カバレッジ等の差分を含むため、将来のコミットでは対象を選別します。

実行手順：[ROLLOUT.md](terraform/ROLLOUT.md)。**READMEとは別の構文・概念・設計理由の学習資料：[LEARNING_GUIDE.md](terraform/LEARNING_GUIDE.md)。**
