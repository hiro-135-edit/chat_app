# 検証記録と実AWSの受入手順

**2026-12-03のPublic Subnet移行結果は[INFRA_STATUS.md](../INFRA_STATUS.md)を優先してください。以下のNAT/EIPの実績は旧構成の履歴です。**

2026-12-02更新。最新の稼働状態は[INFRA_STATUS.md](../INFRA_STATUS.md)を参照してください。包括承認と管理解除の明示承認を受け、AWSへの反映と実機検証を進めています。

## 実環境の結果（12月2日）

| 検証 | 結果 |
|---|---|
| State／管理移管／復元 | 3 StateをS3管理、2 CFN stack管理解除、既存実体import・RDSコピー復元完了 |
| DB | private FargateからTLS、17.12、users 8／rooms 6／messages 38／identities 2、pending migrationなし |
| 本番起動 | ECS 1タスク、ALB healthy、HTTPS ready=200 |
| Vercel | メールpasswordログインとルーム／メッセージCRUD成功。作成した検証データは削除済み |
| 認可 | 未ログインのルーム詳細・作成は401 |
| OAuth | Google/X認証画面へのredirect成功。本人ログイン完了と旧Google Secret失効確認はユーザー指示でスキップ |
| 稼働中deploy | GitHub Actionsから新revisionへ更新、希望数1のまま成功 |
| 全停止 | ECSサービスACTIVE・0タスク・ALB接続なし、RDS stopped、ALB/NAT/EIP/route/Aliasなし。Gatewayと原本snapshot保持 |
| 停止中deploy | run 46825503286成功。ALBなし・0タスクを保ったままchatapp:3を登録 |
| Actions起動 | runtime OIDC成功。EIP属性の参照権限不足を検出し、policy 1個の更新planを反映。部分作成物の片付けも確認。再実行成功、ECS healthy／HTTPS 200 |
| CI | frontend/backend成功、Terraform validate／plan成功。Pythonは追加ケースを含め37件、runtime mockは6件成功 |
| 実時刻の夜間／日曜 | 12月2日21時台のreconcile／夜間deploy成功、ECS 0・RDS stopped・runtimeなしを維持。日曜は未観測 |

停止時のEIP接続解除エラーは、最新状態のplanで再実行して復旧済みです。自動処理をNAT削除とEIP解放の2段階へ修正しました。修正後の夜間reconcileはrun 46880470533で成功。定期運用も有効化しました。稼働中NATからの連続停止は、次の稼働日に追加確認が必要です。

## 以下は準備段階の記録（12月1日）

この節以降の「未実施」「承認後」は当時の状態・手順です。現時点の未完了項目を示すものではありません。第1段階の詳細は[PHASE1_APPROVAL.md](PHASE1_APPROVAL.md)にあります。

## 実施済み

| 確認 | 結果 |
|---|---|
| Terraform fmt / validate | bootstrap・永続・runtimeの3構成で成功 |
| Terraform mock test | 4件成功。停止状態、新規稼働状態、模擬作成、稼働後の停止planを確認 |
| Python制御テスト | 22件成功。時刻境界、起動依存関係、ALB解除、実タスクの停止待ち、再実行、障害時の片付け、夜間デプロイ、秘密入力の一時ファイル保護、plan削除防止など |
| 初回SSM登録テスト | 8件成功。公開ファイル／symlink、弱いJWT鍵、誤ったDB宛先、既存値、AccessDeniedを拒否。部分成功後の再試行でも上書きしない。Python合計30件 |
| Ruby営業時間テスト | 3件・9 assertion成功。日本時間、日曜、07:00/19:00境界、ヘルスチェック例外 |
| Rails readiness | 実RailsアプリをRackで呼び出し、DBを模擬して200/503・秘密値非表示を確認 |
| RuboCop | 変更Ruby 4ファイル、指摘なし |
| Actions構文 | actionlint 1.7.12で、新構文`concurrency.queue`に関する未対応エラーのみ。後述の限定除外では指摘なし |
| 実AWSを読んだplan | [PLAN.md](PLAN.md)。3構成とも恒久リソースの削除・置換なし |
| IAMポリシー検査 | AWS ValidatePolicyで検査可能な8 policyに指摘なし。以前の日次policyの権限シミュレーション9条件でも想定した許可／拒否を確認。実OIDC実行は未検証 |
| CloudFormation移管前の拒否 | preflightが所有中のECS Cluster/Serviceの2 stackを検出し、適用不可として正常に停止 |
| Git履歴調査 | [SECURITY.md](SECURITY.md)。秘密値は表示せず、種類・ファイル・commitだけを調査 |
| 既存State | 移行前バックアップを保持。S3移行後はlineage／serialだけ変更、その他は完全一致。保存済みplanは再作成する |
| S3保護・Lock | 公開禁止・AES256・versioning・TLS強制・削除拒否を取得確認。bootstrap／persistentのLock作成・削除を履歴で確認 |
| bootstrap再plan | S3移行後はNo changes |
| Rails全体 | ローカルPostgreSQLで135 examples、0 failures |
| フロントエンド | Jest 191件成功、TypeScript、本番build、`npm run lint`成功 |
| 本番JWT設定 | 専用署名鍵なし・32文字未満は起動拒否、32文字以上は起動成功 |

`runtime/tests/runtime.tftest.hcl`の`command = apply`は`mock_provider "aws"`が全AWS操作を模擬するテスト内部の指示です。AWSへの`terraform apply`ではなく、テスト用Stateも本番Stateとは別です。現実の通信・待ち時間・AWS API制約を再現するものではありません。

### ローカルテストの実行環境と残る確認

初回のRails試験はDB接続不可で失敗しましたが、その後Dockerを起動し、一時的なPostgreSQL 15（localhost:55432、tmpfs）でdb:prepareと全RSpecを成功させました。検証用コンテナは削除済みで、既存の開発DBは変更していません。Ruby 3.3.10を使用しました。認証ログ除去後にフロントJest、`tsc --noEmit --incremental false`、`npm run build`、`npm run lint`も成功しました。Push後のCIは未実施です。

補足：`npx eslint .`の直接実行は生成物`.next`・coverage・next-env.d.tsまで対象にして失敗しました。既存の検査コマンド`npm run lint`は警告・エラーなしです。Next.jsのlintコマンド廃止予定通知は出ていますが、今回依存更新やlint構成変更は行っていません。無関係な既存`.vscode/settings.json`の末尾空白も変更せず、今回の対象ファイルの`git diff --check`は成功しています。

ローカルログ：`/private/tmp/chatapp-phase0-rails-tests.txt`、`chatapp-phase0-frontend-tests.txt`、`chatapp-phase0-typescript.txt`。ログ・planはGitへ登録しません。PostgreSQL 15でのアプリ試験は、復元予定のRDS 17.12上のデータ・スキーマ確認を代替しません。

追加ログ：`/private/tmp/chatapp-phase1-frontend-build.txt`、`chatapp-phase1-frontend-next-lint.txt`。State移行後に3構成のvalidateとruntime mock 4件も再確認しました。

`queue: max`は[現在のGitHub公式仕様](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency)にある待機キュー設定ですが、actionlint 1.7.12には未実装です。新しい定期jobが待機中のリリースjobを消さないために採用しました。公式リリースのSHA-256を検証して導入したactionlintで、下記の**この1種類だけ**を除外して残りを検査しています。

```bash
actionlint -ignore '^unexpected key "queue" for "concurrency" section\.'
```

## 依存関係・異常系の確認ポイント

- 起動はRDS起動要求 → runtime作成 → ALB active・Public IGW経路active・ECS Public IP設定・RDS available → ALB接続 → ECS 1 → rolloutとDB readiness。
- Public側のblackholeルート、IGW誤指定、Public IP無効は「起動完了」と判定しない。
- 停止はECS 0 → 実タスクSTOPPED → loadBalancers空 → runtime削除 → ECS Public IPとALBの残存検査 → RDS stopped。`ListTasks`の希望状態がSTOPPEDでも実状態は停止途中の場合があるため、RUNNING/STOPPED両方の一覧から`DescribeTasks.lastStatus`を確認する。[AWS ListTasks仕様](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_ListTasks.html)
- タスクが止まらない場合はALBを削除しない。runtime削除が失敗しても、タスク停止後であればRDSの停止を試みる。
- 起動中に19:00を過ぎたら中断・片付けを行う。次回の再確認でも現在時刻に従う。
- デプロイは新revisionと次回起動用ARNを登録。夜間・日曜・停止中・ALB未接続ではサービスを更新しない。昼もdesired_countを変更しない。
- ECSのcircuit breakerが旧revisionへ戻した場合は、タスクがhealthyでも新リリース成功とみなさない。

## ALBがない状態でECSサービスを維持できるか

読み取り調査では、ALBが存在しない状態でも既存サービスが`ACTIVE`、desired/running/pending=0で残っていました。ただしTarget Groupへの設定上の接続は残っていました。

[AWS UpdateService仕様](https://docs.aws.amazon.com/AmazonECS/latest/APIReference/API_UpdateService.html#ECS-UpdateService-request-loadBalancers)は、ECS rolling deploymentで空の`loadBalancers`を渡す接続解除をサポートしています。この変更はdeploymentを開始するので、**先に希望数0とタスク停止を確認**します。コード・mockテストではこれを実装しました。

この証拠から「この環境で毎日の着脱・新ALB作成・再デプロイまで実証済み」とは言えません。以下を承認後に実行して初めて確認済みにします。

## 承認後の実AWS受入チェック

日次workflowは無効にしたまま、[ROLLOUT.md](ROLLOUT.md)の前提を満たして月〜土の許可時間内に実施します。**下記の書き込み操作は一連の対象・planを提示して承認を得てから実行します。** State移行・初回復元・GitHub Push・継続運転の承認はそれぞれ区別します。

1. 初期確認：VPC/Subnet/SG/ECR/ACM/元snapshotのID、ECS desired=0、S3 Gateway EndpointのID、RDS private設定、Stateの管理先を記録。秘密値は記録しない。
2. runtime：ALB・Listener2個・Aliasだけの作成planを確認。NAT/EIPは0件。
3. 起動：`python3 scripts/infra/control.py reconcile --execute`。RDS available、Public SubnetのIGWルートactive、ECSに自動Public IPあり、実行revision、TG healthy、`https://api.chatroomblog.com/health/ready`=200を確認。
4. Vercel：productionの`BACKEND_API_URL`と共有トークン参照を確認し、Web画面からログイン・一覧・読み取りを確認。DBへのテスト投稿などのデータ変更は合意した内容で行う。DNS apex/wwwの値が維持されていることも確認。
5. 昼デプロイ：新しいdigestのreleaseを配信し、desired=1のままrevisionだけ更新され、rollbackなくhealthyになることを確認。
6. 停止：`python3 scripts/infra/control.py stop --execute`。事前にruntime削除planを確認。ECS `ACTIVE`・desired/running/pending=0・loadBalancers空、RDS stopped、ALB/Alias/NAT/デフォルトルートなし、EIP解放済みを確認。削除済みNATの履歴が`deleted`で残るのは正常。
7. 永続保護：VPC/Subnet/SG/ECR/ACM/元snapshot/S3 Gateway Endpointが同じIDで残り、S3 Gatewayのルートだけが維持されていることを確認。
8. 停止中デプロイ：ALBなし・desired=0のままreleaseを登録。ECSタスクが増えず、新ARNがSSMに保存されることを確認。夜間・日曜は別途その実時刻で確認する。時刻を偽る本番overrideは作らない。
9. 再起動：許可時間内に再度reconcileし、新ALBのDNSへAliasが更新され、NAT/EIPは作成されず、停止中に配信したrevisionが起動することを確認。
10. 再停止：2回stopしても安全に収束し、ALB・ECS Public IP等の停止対象が残らないことを確認。実測した起動・停止時間をCOSTS.mdへ反映し、06:00の準備開始で足りるかを判断。

失敗時はAWSの実状態とStateを読み直します。タグ付きだがStateにないNAT/EIPが見つかった場合は、自動で一括削除せず、個別IDの取り込み／削除計画を提示します。`terraform destroy`、既存Stateの削除、無承認のDB再作成で回避しません。

## 自動運転を有効にする条件

上記受入を通過し、StateがS3へ移行済み、GitHub OIDCとEnvironment承認設定が有効、秘密値交換とGit履歴の対応方針が決まった後に、継続したAWS作成削除の承認を受けます。最初の1週間は06:00/07:00/19:00の実行ログと料金を確認します。GitHub cron遅延やサービス起動時間により07:00の準備完了と19:00ちょうどの課金停止は保証できないため、API時間制限と定期再確認を併用します。
