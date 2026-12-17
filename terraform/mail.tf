# SESとメール用DNSは停止時間にも保持します。専用IP・NAT・新規ECSサービスは作りません。
locals {
  mail_domain   = "chatroomblog.com"
  mail_from     = "noreply@${local.mail_domain}"
  bounce_domain = "bounce.${local.mail_domain}"
}

resource "aws_sesv2_configuration_set" "transactional" {
  configuration_set_name = "chatapp-transactional"
  suppression_options { suppressed_reasons = ["BOUNCE", "COMPLAINT"] }
  delivery_options { tls_policy = "REQUIRE" }
  lifecycle { prevent_destroy = true }
}

resource "aws_sesv2_email_identity" "app" {
  email_identity         = local.mail_domain
  configuration_set_name = aws_sesv2_configuration_set.transactional.configuration_set_name
  dkim_signing_attributes { next_signing_key_length = "RSA_2048_BIT" }
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "ses_dkim" {
  count   = 3
  zone_id = aws_route53_zone.main.zone_id
  name    = "${aws_sesv2_email_identity.app.dkim_signing_attributes[0].tokens[count.index]}._domainkey.${local.mail_domain}"
  type    = "CNAME"
  ttl     = 300
  records = ["${aws_sesv2_email_identity.app.dkim_signing_attributes[0].tokens[count.index]}.dkim.amazonses.com"]
  lifecycle { prevent_destroy = true }
}

resource "aws_sesv2_email_identity_mail_from_attributes" "app" {
  email_identity         = aws_sesv2_email_identity.app.email_identity
  mail_from_domain       = local.bounce_domain
  behavior_on_mx_failure = "REJECT_MESSAGE"
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "ses_mail_from_mx" {
  zone_id = aws_route53_zone.main.zone_id
  name    = local.bounce_domain
  type    = "MX"
  ttl     = 300
  records = ["10 feedback-smtp.ap-northeast-1.amazonses.com"]
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "ses_spf" {
  zone_id = aws_route53_zone.main.zone_id
  name    = local.bounce_domain
  type    = "TXT"
  ttl     = 300
  records = ["v=spf1 include:amazonses.com -all"]
  lifecycle { prevent_destroy = true }
}

resource "aws_route53_record" "ses_dmarc" {
  zone_id = aws_route53_zone.main.zone_id
  name    = "_dmarc.${local.mail_domain}"
  type    = "TXT"
  ttl     = 300
  # DKIMはFromと完全一致、MAIL FROMのSPFはサブドメインの一致を許可します。
  records = ["v=DMARC1; p=quarantine; adkim=s; aspf=r; pct=100"]
  lifecycle { prevent_destroy = true }
}

# 乱数APIのみを利用し、Secrets Managerの保存用リソースは作りません。
# ephemeral + value_wo により、認証用の秘密値をStateや保存Planへ残しません。
ephemeral "aws_secretsmanager_random_password" "email_token" {
  password_length     = 96
  exclude_punctuation = true
}

resource "aws_ssm_parameter" "email_token" {
  name             = "/chatapp/secrets/EMAIL_TOKEN_SECRET"
  type             = "SecureString"
  tier             = "Standard"
  value_wo         = ephemeral.aws_secretsmanager_random_password.email_token.random_password
  value_wo_version = 1
  lifecycle { prevent_destroy = true }
}

resource "aws_iam_role_policy" "send_mail" {
  name = "send-transactional-mail"
  role = aws_iam_role.task.id
  lifecycle { prevent_destroy = true }
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow"
      Action   = ["ses:SendEmail"]
      Resource = [aws_sesv2_email_identity.app.arn, aws_sesv2_configuration_set.transactional.arn]
      Condition = { StringEquals = {
        "aws:RequestedRegion" = "ap-northeast-1"
        "ses:FromAddress"     = local.mail_from
      } }
    }]
  })
}
