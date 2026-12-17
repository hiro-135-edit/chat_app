locals {
  runtime_config = {
    aws_account_id        = var.aws_account_id
    region                = "ap-northeast-1"
    vpc_id                = aws_vpc.main.id
    public_subnet_ids     = [aws_subnet.main["public_a"].id, aws_subnet.main["public_c"].id]
    ecs_subnet_ids        = [aws_subnet.main["public_a"].id]
    ecs_sg_id             = aws_security_group.main["ecs"].id
    alb_sg_id             = aws_security_group.main["alb"].id
    public_route_table_id = aws_route_table.public.id
    internet_gateway_id   = aws_internet_gateway.main.id
    target_group_arn      = aws_lb_target_group.app.arn
    certificate_arn       = aws_acm_certificate.api.arn
    zone_id               = aws_route53_zone.main.zone_id
    api_domain            = "api.chatroomblog.com"
    cluster               = aws_ecs_cluster.main.name
    service               = aws_ecs_service.main.name
    db_identifier         = aws_db_instance.main.identifier
    db_address            = aws_db_instance.main.address
    execution_role_arn    = aws_iam_role.execution.arn
    task_role_arn         = aws_iam_role.task.arn
    log_group             = aws_cloudwatch_log_group.app.name
    mail = {
      enabled           = var.production_email_enabled
      domain            = local.mail_domain
      from_address      = local.mail_from
      public_url        = "https://chatroomblog.com"
      configuration_set = aws_sesv2_configuration_set.transactional.configuration_set_name
      worker            = local.mail_worker
    }
  }
}

# Only non-secret connection metadata is exported. Runtime cannot read persistent state.
resource "aws_ssm_parameter" "runtime_config" {
  name  = "/chatapp/infra/runtime-config"
  type  = "String"
  value = jsonencode(local.runtime_config)
  lifecycle { prevent_destroy = true }
}

output "runtime_config" { value = local.runtime_config }
