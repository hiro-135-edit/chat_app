locals {
  mail_identity_arn = "arn:aws:ses:ap-northeast-1:${var.aws_account_id}:identity/chatroomblog.com"
  mail_config_arn   = "arn:aws:ses:ap-northeast-1:${var.aws_account_id}:configuration-set/chatapp-transactional"
  mail_token_arn    = "arn:aws:ssm:ap-northeast-1:${var.aws_account_id}:parameter/chatapp/secrets/EMAIL_TOKEN_SECRET"
}

resource "aws_iam_role_policy" "mail_read" {
  for_each = toset(["plan", "apply", "deploy"])
  name     = "read-mail-readiness"
  role     = aws_iam_role.github[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["ses:GetAccount", "ssm:DescribeParameters"], Resource = "*" },
    { Effect = "Allow", Action = ["ses:GetEmailIdentity", "ses:GetConfigurationSet", "ses:ListTagsForResource"], Resource = [local.mail_identity_arn, local.mail_config_arn] }
  ] })
}

resource "aws_iam_role_policy" "mail_plan" {
  for_each = toset(["plan", "apply"])
  name     = "mail-parameter-lifecycle"
  role     = aws_iam_role.github[each.key].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["secretsmanager:GetRandomPassword"], Resource = "*" },
    { Effect = "Allow", Action = ["ssm:GetParameter", "ssm:ListTagsForResource"], Resource = local.mail_token_arn }
  ] })
}

resource "aws_iam_role_policy" "mail_apply" {
  name = "provision-transactional-mail"
  role = aws_iam_role.github["apply"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    {
      Effect = "Allow", Resource = [local.mail_identity_arn, local.mail_config_arn]
      Action = [
        "ses:CreateEmailIdentity", "ses:PutEmailIdentityDkimAttributes", "ses:PutEmailIdentityDkimSigningAttributes",
        "ses:PutEmailIdentityMailFromAttributes", "ses:PutEmailIdentityConfigurationSetAttributes", "ses:PutEmailIdentityFeedbackAttributes",
        "ses:CreateConfigurationSet", "ses:PutConfigurationSetDeliveryOptions", "ses:PutConfigurationSetSuppressionOptions",
        "ses:PutConfigurationSetReputationOptions", "ses:PutConfigurationSetSendingOptions", "ses:PutConfigurationSetTrackingOptions",
        "ses:TagResource", "ses:UntagResource"
      ]
      Condition = { StringEquals = { "aws:RequestedRegion" = "ap-northeast-1" } }
    },
    { Effect = "Allow", Action = ["ssm:PutParameter", "ssm:AddTagsToResource", "ssm:RemoveTagsFromResource"], Resource = local.mail_token_arn }
  ] })
}
