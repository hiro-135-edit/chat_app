# mock_providerだけを使い、実AWSには接続しません。
mock_provider "aws" {
  mock_resource "aws_sesv2_email_identity" {
    defaults = {
      arn                     = "arn:aws:ses:ap-northeast-1:204681964164:identity/chatroomblog.com"
      dkim_signing_attributes = { tokens = ["dkim1", "dkim2", "dkim3"] }
    }
  }
  mock_resource "aws_sesv2_configuration_set" {
    defaults = { arn = "arn:aws:ses:ap-northeast-1:204681964164:configuration-set/chatapp-transactional" }
  }
}

variables {
  restore_snapshot_identifier = "chat-app-db-restore-pg17"
  import_existing             = false
}

run "mail_infrastructure_is_safe_before_activation" {
  command = apply
  assert {
    condition     = !output.runtime_config.mail.enabled
    error_message = "Production delivery must remain disabled until SES verification and sandbox removal."
  }
  assert {
    condition = (
      output.runtime_config.mail.worker.name == "mail-worker" &&
      output.runtime_config.mail.worker.essential &&
      output.runtime_config.mail.worker.entryPoint == ["bundle", "exec", "rails", "runner", "script/security_mail_worker.rb"] &&
      output.runtime_config.mail.worker.stopTimeout == 60 &&
      output.runtime_config.mail.worker.dependsOn == [{ containerName = "rails-api", condition = "HEALTHY" }] &&
      output.runtime_config.mail.worker.healthCheck.interval == 30 &&
      output.runtime_config.mail.worker.healthCheck.command[0] == "CMD" &&
      jsondecode(aws_ssm_parameter.runtime_config.value).mail.worker == output.runtime_config.mail.worker
    )
    error_message = "Terraform must publish the worker command, Rails readiness dependency and heartbeat check through SSM."
  }
  assert {
    condition     = length(aws_route53_record.ses_dkim) == 3 && aws_sesv2_email_identity.app.dkim_signing_attributes[0].next_signing_key_length == "RSA_2048_BIT"
    error_message = "SES requires three DKIM CNAME records and 2048-bit keys."
  }
  assert {
    condition     = aws_route53_record.ses_spf.name == "bounce.chatroomblog.com" && aws_route53_record.ses_spf.records == toset(["v=spf1 include:amazonses.com -all"])
    error_message = "SPF must authenticate the custom MAIL FROM domain."
  }
  assert {
    condition     = aws_sesv2_email_identity_mail_from_attributes.app.behavior_on_mx_failure == "REJECT_MESSAGE" && aws_route53_record.ses_dmarc.records == toset(["v=DMARC1; p=quarantine; adkim=s; aspf=r; pct=100"])
    error_message = "Invalid MAIL FROM must fail closed and DMARC must enforce alignment."
  }
  assert {
    condition     = aws_ssm_parameter.email_token.type == "SecureString" && aws_ssm_parameter.email_token.tier == "Standard" && aws_ssm_parameter.email_token.value_wo == null && aws_ssm_parameter.email_token.value_wo_version == 1
    error_message = "The email signing key must use a write-only standard SecureString."
  }
  assert {
    condition     = jsondecode(aws_iam_role_policy.send_mail.policy).Statement[0].Action == ["ses:SendEmail"] && jsondecode(aws_iam_role_policy.send_mail.policy).Statement[0].Condition.StringEquals["ses:FromAddress"] == "noreply@chatroomblog.com"
    error_message = "Task permissions must only send mail from the application address."
  }
  assert {
    condition = (
      jsondecode(aws_iam_role_policy.secrets.policy).Statement[0].Action == ["ssm:GetParameters"] &&
      toset(jsondecode(aws_iam_role_policy.secrets.policy).Statement[0].Resource) == toset([
        "arn:aws:ssm:ap-northeast-1:204681964164:parameter/chatapp/secrets/DATABASE_URL",
        "arn:aws:ssm:ap-northeast-1:204681964164:parameter/chatapp/secrets/SECRET_KEY_BASE",
        "arn:aws:ssm:ap-northeast-1:204681964164:parameter/chatapp/secrets/BFF_SHARED_TOKEN",
        "arn:aws:ssm:ap-northeast-1:204681964164:parameter/chatapp/secrets/DEVISE_JWT_SECRET_KEY",
        "arn:aws:ssm:ap-northeast-1:204681964164:parameter/chatapp/secrets/EMAIL_TOKEN_SECRET"
      ])
    )
    error_message = "ECS may only read the five application parameters; wildcard access is forbidden."
  }
  assert {
    condition     = aws_ecs_service.main.desired_count == 0 && aws_ecs_service.main.network_configuration[0].assign_public_ip
    error_message = "Mail provisioning must not start ECS or change its public outbound path."
  }
}

run "activation_changes_only_the_runtime_mail_flag" {
  command = plan
  variables { production_email_enabled = true }
  assert {
    condition     = output.runtime_config.mail.enabled && aws_ecs_service.main.desired_count == 0 && output.runtime_config.mail.worker == run.mail_infrastructure_is_safe_before_activation.runtime_config.mail.worker
    error_message = "The operating-hours controller must retain ownership of desired_count."
  }
}
