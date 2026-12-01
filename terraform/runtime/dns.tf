resource "aws_route53_record" "api" {
  count   = var.enabled ? 1 : 0
  zone_id = var.config.zone_id
  name    = var.config.api_domain
  type    = "A"
  alias {
    name                   = aws_lb.app[0].dns_name
    zone_id                = aws_lb.app[0].zone_id
    evaluate_target_health = true
  }
}

output "alb_arn" { value = try(aws_lb.app[0].arn, null) }
