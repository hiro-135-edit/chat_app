# 第2段階：CloudFormation移管の変更計画

2026-12-02更新。**CloudFormationの2 stackの管理解除は完了しました。** ClusterのRetain変更だけを実行し、Serviceの置換change setは実行していません。Serviceは削除防護roleとRetainResourcesを使用し、両stackはDELETE_COMPLETE、ECSは同じARN・ACTIVE・タスク0を維持。preflightも成功しました。以下は計画と承認・検証の記録です。

**追加実施：**包括承認後、Clusterのchange setを実行し、UPDATE_COMPLETE・Retain 2属性を確認しました。防護roleとinline policyも作成済みで、実roleの権限シミュレーションでもServiceの削除・更新・作成を明示的に拒否することを確認済みです。Serviceの置換change setは実行していません。stack削除は一度自動承認審査に拒否されましたが、ユーザーの明示承認後に上記の手順で完了しました。以下の「未承認」等は当初の承認単位の記録です。

## AWSのchange set結果

両方とも`Status=CREATE_COMPLETE`、`ExecutionStatus=AVAILABLE`です。これは計画作成の完了を意味し、実リソースへの反映完了ではありません。

| 変更予定 | Action | Replacement | Scope | 判断 |
|---|---|---|---|---|
| `chatapp-retain-20261201-cluster` | Modify | **False** | DeletionPolicy、UpdateReplacePolicy | 保持設定2個の追加だけ。次の承認で実行可能 |
| `chatapp-retain-20261201-service` | Modify | **True** | 空、詳細なし | **実行しない**。実体の保持を保証する計画ではない |

Clusterの各属性は`RequiresRecreation=Never`、変更後は`Retain`です。Serviceのchange setではPhysicalResourceIdも空ですが、`list-stack-resources`には現在のECS Service ARNが残っています。この不一致を「CloudFormationの管理外になった」と解釈しません。

読み取り調査で、Serviceは2026-03-23の作成時に`ECS Deployment Circuit Breaker was triggered`で失敗し、CREATE_FAILEDのまま実体が残ったことを確認しました。今回の作業で起こした失敗ではありません。失敗リソースは更新時に再処理されるため、このstackを通常の更新として扱えません。元の起動失敗の根本原因はこのイベントだけでは断定できません。

証跡はGit除外の`.infra-local/cfn-transfer/`に保存：`cluster-describe.json`、`service-describe.json`、`service-resources.json`、`service-events.json`。作成後もECSは同じARN、ACTIVE、desired/running/pending=0でした。

| 対象stack | 実リソース | 現状 |
|---|---|---|
| `Infra-ECS-Cluster-chatapp-ecs-c4f10046` | `ECSCluster` → `chatapp-ecs` | CREATE_COMPLETE、Retainなし |
| `ECS-Console-V2-Service-nginx-task-service-vsvl6nbk-chatapp-ecs-e645b7c3` | `ECSService` → `nginx-task-service-vsvl6nbk` | CREATE_FAILED、Retainなし |

他にも過去の失敗stackを確認しましたが、この2つ以外の一括削除は計画に含めません。実リソースがない失敗記録や、古いTarget Groupの管理記録も区別して扱います。

## ローカルで用意した変更案

`.infra-local/cfn-transfer/`に元テンプレートと変更案、create-change-set要求JSONを保存しています。権限600・Git除外です。

- Cluster：`DeletionPolicy: Retain`と`UpdateReplacePolicy: Retain`だけを追加。Propertiesの変更なし。
- Service：同じ2つの保持設定を追加。元テンプレートの`DesiredCount=1`を`0`へ変更、`LoadBalancers`を空配列にし、`HealthCheckGracePeriodSeconds=0`を明示。
- ServiceのAWS実体はすでに希望数0ですが、元テンプレートは1のため、そのまま失敗stackを再実行すると起動を試みる危険があります。ALBも存在しないため、停止状態で接続を解除できる変更案にしています。

CREATE_FAILEDでは、更新時に失敗リソースの再処理が発生し得ます。**ローカル差分だけで安全な更新だと断定せず、まずAWS側のchange setを確認します。** リソースの置換・再作成・意図しないプロパティ変更があれば実行しません。

## 承認・実施済みの変更予定作成コマンド

```bash
aws cloudformation create-change-set --region ap-northeast-1 \
  --cli-input-json file://.infra-local/cfn-transfer/cluster-change-set.json
aws cloudformation create-change-set --region ap-northeast-1 \
  --cli-input-json file://.infra-local/cfn-transfer/service-change-set.json

aws cloudformation describe-change-set --region ap-northeast-1 \
  --stack-name Infra-ECS-Cluster-chatapp-ecs-c4f10046 \
  --change-set-name chatapp-retain-20261201-cluster
aws cloudformation describe-change-set --region ap-northeast-1 \
  --stack-name ECS-Console-V2-Service-nginx-task-service-vsvl6nbk-chatapp-ecs-e645b7c3 \
  --change-set-name chatapp-retain-20261201-service
```

この承認範囲では変更予定のメタデータだけをAWSへ登録します。ECSの設定は反映せず、希望数・実タスク・stack本体は変更しません。既に同名change setがある場合は内容を確認し、無断削除して作り直しません。

## 当初の移管手順と変更点

1. Action・Replacement・変更属性と物理リソースIDを確認し、実行内容を再提示する。
2. 承認後、失敗stackの再処理では`--disable-rollback`を指定して実行する。結果が想定外なら停止し、同じ操作を盲目的に繰り返さない。
3. AWSから取得し直したテンプレートにRetainがあること、stackが安定状態であること、ECSのIDと希望数0が維持されていることを確認する。
4. **別途承認後に**保持設定を確認した2 stackを削除し、ECS実体が残ったことを確認する。
5. `preflight.py`で管理重複がないと確認し、永続基盤の最新Terraform planを再提示してからimportを確定する。

上記のうちServiceのRetain反映は、今回の置換判定により採用しません。以降は次節の削除防護を使う案を分けて確認します。

`delete-stack --retain-resources`はDELETE_FAILED向けの機能なので、現在のCREATE_FAILEDにそのまま指定して安全だとみなすことはしません。Retain設定の更新ができない場合も、実体を削除して再作成する迂回は行いません。

復旧は、元テンプレート・stack events・実際のECS状態を照合して判断します。失敗stackを無断rollback/deleteしません。change setが変更なしで失敗した場合も、Retainが保存されたとみなさずテンプレートを再確認します。

参考：[失敗stackとchange set](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/stack-failure-options.html)、[DeletionPolicy](https://docs.aws.amazon.com/AWSCloudFormation/latest/TemplateReference/aws-attribute-deletionpolicy.html)、[delete-stackのretain-resources](https://docs.aws.amazon.com/cli/latest/reference/cloudformation/delete-stack.html)。

## 次の承認対象：Clusterの保持設定とServiceの削除防護を準備

**未承認・未実行です。stack削除はこの承認対象に含みません。**

| 操作 | 変更・影響 |
|---|---|
| Clusterのchange setを実行 | 既存ClusterのPropertiesは変更せず、CloudFormation側の保持設定2個を追加。置換なし。ECSタスクは0を維持 |
| 一時IAM role 1個を作成 | `chatapp-cfn-retain-guard-20261201`。CloudFormationだけが引き受ける移管用role |
| inline policy 1個を設定 | `deny-resource-mutations`。対象ServiceのDescribeServices／ListTagsForResourceだけ許可。それ以外の全Actionを明示的に拒否 |
| 設定・権限を読み取り検証 | Retain、物理ID、希望数0、IAMの実ポリシー、許可／拒否のシミュレーションを照合 |

一時roleはAWSリソースを作成・更新・削除できません。元のCI用roleやbootstrap Stateは変更しません。このroleは恒常運用に追加せず、管理移管完了後に別途承認して削除する予定です。IAMの基本料金は増えません。

作成前の読み取り検証：AWS ValidatePolicyで権限policy・信頼policyとも指摘0件。SimulateCustomPolicyの10条件で、対象Serviceの読み取り2操作はallowed、ECSの作成／更新／削除／タグ変更とVPC削除・IAM policy変更・別roleへの切替はexplicitDenyでした。証跡は`guard-identity-validation.json`、`guard-trust-validation.json`、`guard-simulation.json`。作成後も実roleを再検査します。これはCloudFormationの管理解除まで実証した結果ではありません。

roleの信頼先は標準の`cloudformation.amazonaws.com`のみです。許可resourceは既存Service ARN 1個に限定し、`Deny`＋`NotAction`で読み取り2操作以外を拒否します。Registry用のSourceArn条件を通常stack用roleに流用していません。

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "ReadExistingService",
      "Effect": "Allow",
      "Action": ["ecs:DescribeServices", "ecs:ListTagsForResource"],
      "Resource": "arn:aws:ecs:ap-northeast-1:204681964164:service/chatapp-ecs/nginx-task-service-vsvl6nbk"
    },
    {
      "Sid": "DenyAllOtherActions",
      "Effect": "Deny",
      "NotAction": ["ecs:DescribeServices", "ecs:ListTagsForResource"],
      "Resource": "*"
    }
  ]
}
```

```bash
# 以下は次の承認後だけ実行。対象change setの判定を再確認してから使う
aws cloudformation execute-change-set --region ap-northeast-1 \
  --change-set-name arn:aws:cloudformation:ap-northeast-1:204681964164:changeSet/chatapp-retain-20261201-cluster/c56e2360-6baa-4287-b2ad-39ca623df05b \
  --client-request-token chatapp-cluster-retain-20261201
aws cloudformation describe-stacks --region ap-northeast-1 \
  --stack-name Infra-ECS-Cluster-chatapp-ecs-c4f10046
aws cloudformation get-template --region ap-northeast-1 \
  --stack-name Infra-ECS-Cluster-chatapp-ecs-c4f10046

aws iam create-role --cli-input-json file://.infra-local/cfn-transfer/guard-create-role.json
aws iam put-role-policy --cli-input-json file://.infra-local/cfn-transfer/guard-put-policy.json
aws iam get-role-policy --role-name chatapp-cfn-retain-guard-20261201 \
  --policy-name deny-resource-mutations
aws iam simulate-principal-policy \
  --policy-source-arn arn:aws:iam::204681964164:role/chatapp-cfn-retain-guard-20261201 \
  --action-names ecs:DescribeServices ecs:DeleteService ecs:UpdateService ecs:CreateService \
  --resource-arns arn:aws:ecs:ap-northeast-1:204681964164:service/chatapp-ecs/nginx-task-service-vsvl6nbk
```

既存roleが同名で存在した場合は内容を調査し、無断上書きしません。Cluster更新が失敗・置換に変化した場合も停止し、eventsとECS実体を確認します。一時roleの権限が意図と違う場合はstack操作へ進みません。

## その後のService管理解除案（まだ実行を承認していない範囲）

通常の`delete-stack`ではServiceも消える可能性があります。そのため、上の読み取り専用roleを`RoleARN`に指定し、**ECSの削除・更新をIAMで拒否したまま**stack管理解除を試みる案です。AWS公式仕様ではDeleteStackは指定roleの認証を使い、DELETE_FAILEDになったstackは`RetainResources`で実体を残して削除できます。これらを組み合わせた移管案であり、この環境での実証はまだありません。

1. 実roleの明示的拒否を確認し、Service ARNとタスク0、stackの資源がECSService 1個だけであることを再確認する。
2. **別途承認後**に`delete-stack --cli-input-json file://.infra-local/cfn-transfer/service-delete-guarded.json`を実行。role ARNを省略しない。FORCE_DELETE_STACKは使わない。
3. DELETE_FAILEDなら、理由がECS操作のAccessDeniedであること、Serviceが同じARN・ACTIVE・0のままであることを確認する。roleを引き受けられない等の別の失敗では先へ進まない。
4. 結果を提示し、承認した範囲で`delete-stack --cli-input-json file://.infra-local/cfn-transfer/service-delete-retain.json`へ進む。`RetainResources=["ECSService"]`と同じ防護roleを必須にする。最初の操作で既にDELETE_COMPLETEかつServiceが残った場合は2度目の削除をしない。
5. stackが削除されてもServiceが維持されたことを確認する。Cluster側もRetain確認後に別途承認してstackを削除する。その後preflightとTerraform planを再取得し、importはさらに承認後に実施する。
6. Service stack管理解除を確認するまで防護roleを消さない。完了後にrole／inline policyの削除を提示して承認を得る。

途中失敗時は防護roleを維持し、書き込み権限を足す回避は行いません。CloudFormationへの管理情報の削除自体は元に戻せないため、元templateと物理IDを保持します。実リソースが残ったことを確認してTerraformへ引き継ぎます。未承認のrollbackやService再作成は実施しません。

参考：[DeleteStackのRoleARN／RetainResources](https://docs.aws.amazon.com/AWSCloudFormation/latest/APIReference/API_DeleteStack.html)、[CloudFormation service roleの権限制限](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/using-iam-servicerole.html)。
