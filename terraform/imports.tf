import {
  for_each = var.import_existing ? { main = "vpc-0f6301c1d3dfefc55" } : {}
  to       = aws_vpc.main
  id       = each.value
}

import {
  for_each = var.import_existing ? {
    public_a = "subnet-00d9fd2a1efb02674"
    public_c = "subnet-0645d19458848af31"
    app_a    = "subnet-06cf3c4c01d23e01b"
    db_a     = "subnet-026ff5c1f77f621f0"
  } : {}
  to = aws_subnet.main[each.key]
  id = each.value
}
import {
  for_each = var.import_existing ? { main = "igw-056abd9eff4cc3378" } : {}
  to       = aws_internet_gateway.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "rtb-008d8c487d6bf57cf" } : {}
  to       = aws_route_table.public
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "rtb-01354b14debc79eeb" } : {}
  to       = aws_route_table.app
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "rtb-08b3ce75302a95afc" } : {}
  to       = aws_route_table.db
  id       = each.value
}
import {
  for_each = var.import_existing ? {
    public_a = "subnet-00d9fd2a1efb02674/rtb-008d8c487d6bf57cf"
    public_c = "subnet-0645d19458848af31/rtb-008d8c487d6bf57cf"
    app_a    = "subnet-06cf3c4c01d23e01b/rtb-01354b14debc79eeb"
    db_a     = "subnet-026ff5c1f77f621f0/rtb-08b3ce75302a95afc"
  } : {}
  to = aws_route_table_association.main[each.key]
  id = each.value
}
import {
  for_each = var.import_existing ? { alb = "sg-02b4d092ecd8038af", ecs = "sg-002e489c2f8bea80b", rds = "sg-0944ae9b0d26afa08" } : {}
  to       = aws_security_group.main[each.key]
  id       = each.value
}
import {
  for_each = var.import_existing ? { "80" = "sgr-0abc6fc3226b5426f", "443" = "sgr-0f2eba10c86640c2e" } : {}
  to       = aws_vpc_security_group_ingress_rule.alb[each.key]
  id       = each.value
}
import {
  for_each = var.import_existing ? { "80" = "sgr-0912402bba414f14d", "443" = "sgr-0948f0504d97aec62" } : {}
  to       = aws_vpc_security_group_egress_rule.alb[each.key]
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "sgr-0d90413134468fb45" } : {}
  to       = aws_vpc_security_group_ingress_rule.ecs_http
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "sgr-0d78e9acb0a3047b3" } : {}
  to       = aws_vpc_security_group_ingress_rule.ecs_self_https
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "sgr-069edc7d0cf5972fe" } : {}
  to       = aws_vpc_security_group_egress_rule.ecs
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "sgr-05f13e8eb93ef961a" } : {}
  to       = aws_vpc_security_group_ingress_rule.rds
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "chatapp-db-subnet-group" } : {}
  to       = aws_db_subnet_group.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "chatapp-ecs" } : {}
  to       = aws_ecs_cluster.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "chatapp-ecs" } : {}
  to       = aws_ecs_cluster_capacity_providers.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "chatapp-ecs/nginx-task-service-vsvl6nbk" } : {}
  to       = aws_ecs_service.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "/ecs/nginx-task" } : {}
  to       = aws_cloudwatch_log_group.app
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "arn:aws:elasticloadbalancing:ap-northeast-1:204681964164:targetgroup/nginx-target/08930d5fe109b1aa" } : {}
  to       = aws_lb_target_group.app
  id       = each.value
}
import {
  for_each = var.import_existing ? toset(["rails-api", "nginx"]) : toset([])
  to       = aws_ecr_repository.app[each.key]
  id       = each.key
}
import {
  for_each = var.import_existing ? { main = "Z059166927ZV2X5ZX6GYQ" } : {}
  to       = aws_route53_zone.main
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "arn:aws:acm:ap-northeast-1:204681964164:certificate/fb0210c9-f179-4540-9830-feb1f53cd580" } : {}
  to       = aws_acm_certificate.api
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "Z059166927ZV2X5ZX6GYQ__dec38319b611556333d58f821ddaf801.api.chatroomblog.com_CNAME" } : {}
  to       = aws_route53_record.validation
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "Z059166927ZV2X5ZX6GYQ_chatroomblog.com_A" } : {}
  to       = aws_route53_record.frontend
  id       = each.value
}
import {
  for_each = var.import_existing ? { main = "Z059166927ZV2X5ZX6GYQ_www.chatroomblog.com_CNAME" } : {}
  to       = aws_route53_record.www
  id       = each.value
}
