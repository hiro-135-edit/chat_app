resource "aws_security_group" "main" {
  for_each = {
    alb = { name = "alb-sg", description = "alb-secure" }
    ecs = { name = "ecs-sg", description = "ecs-secure" }
    rds = { name = "rds-sg", description = "rds-secure" }
  }
  name        = each.value.name
  description = each.value.description
  vpc_id      = aws_vpc.main.id
  lifecycle { prevent_destroy = true }
}

resource "aws_vpc_security_group_ingress_rule" "alb" {
  for_each          = toset(["80", "443"])
  security_group_id = aws_security_group.main["alb"].id
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_egress_rule" "alb" {
  for_each                     = toset(["80", "443"])
  security_group_id            = aws_security_group.main["alb"].id
  ip_protocol                  = "tcp"
  from_port                    = tonumber(each.value)
  to_port                      = tonumber(each.value)
  referenced_security_group_id = aws_security_group.main["ecs"].id
}

resource "aws_vpc_security_group_ingress_rule" "ecs_http" {
  security_group_id            = aws_security_group.main["ecs"].id
  ip_protocol                  = "tcp"
  from_port                    = 80
  to_port                      = 80
  referenced_security_group_id = aws_security_group.main["alb"].id
}

# Preserve this existing rule during adoption; a later tightening is a separate change.
resource "aws_vpc_security_group_ingress_rule" "ecs_self_https" {
  security_group_id            = aws_security_group.main["ecs"].id
  ip_protocol                  = "tcp"
  from_port                    = 443
  to_port                      = 443
  referenced_security_group_id = aws_security_group.main["ecs"].id
}

resource "aws_vpc_security_group_egress_rule" "ecs" {
  security_group_id = aws_security_group.main["ecs"].id
  ip_protocol       = "-1"
  cidr_ipv4         = "0.0.0.0/0"
}

resource "aws_vpc_security_group_ingress_rule" "rds" {
  security_group_id            = aws_security_group.main["rds"].id
  ip_protocol                  = "tcp"
  from_port                    = 5432
  to_port                      = 5432
  referenced_security_group_id = aws_security_group.main["ecs"].id
}
