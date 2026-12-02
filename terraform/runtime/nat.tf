# One Public NAT in AZ 1a. ECS and RDS retain private addresses.
resource "aws_eip" "nat" {
  count  = var.enabled || var.retain_nat_eip ? 1 : 0
  domain = "vpc"
  tags   = { Name = "chatapp-runtime-nat" }
}

resource "aws_nat_gateway" "app" {
  count             = var.enabled ? 1 : 0
  allocation_id     = aws_eip.nat[0].id
  subnet_id         = var.config.nat_subnet_id
  connectivity_type = "public"
  tags              = { Name = "chatapp-runtime-nat" }
  timeouts {
    create = "30m"
    delete = "30m"
  }
}

resource "aws_route" "nat" {
  count                  = var.enabled ? 1 : 0
  route_table_id         = var.config.app_route_table_id
  destination_cidr_block = "0.0.0.0/0"
  nat_gateway_id         = aws_nat_gateway.app[0].id
}

# Initial plan replaces the stale route target with the NEW NAT, retaining
# ownership in runtime state. After first apply, leave this flag false forever.
import {
  for_each = var.adopt_legacy_nat_route ? toset(["legacy"]) : toset([])
  to       = aws_route.nat[0]
  id       = "${var.config.app_route_table_id}_0.0.0.0/0"
}

output "nat_gateway_id" { value = try(aws_nat_gateway.app[0].id, null) }
output "nat_eip_allocation_id" { value = try(aws_eip.nat[0].id, null) }
