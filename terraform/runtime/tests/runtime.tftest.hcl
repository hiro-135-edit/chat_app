mock_provider "aws" {
  mock_resource "aws_lb" {
    defaults = {
      arn      = "arn:aws:elasticloadbalancing:ap-northeast-1:204681964164:loadbalancer/app/ecs-alb/0000000000000000"
      dns_name = "ecs-alb.example.elb.amazonaws.com"
      zone_id  = "Z0000000000000"
    }
  }
}

variables {
  config = {
    aws_account_id     = "204681964164"
    vpc_id             = "vpc-00000000000000001"
    public_subnet_ids  = ["subnet-00000000000000001", "subnet-00000000000000002"]
    app_subnet_id      = "subnet-00000000000000003"
    alb_sg_id          = "sg-00000000000000001"
    app_route_table_id = "rtb-00000000000000001"
    nat_subnet_id      = "subnet-00000000000000001"
    target_group_arn   = "arn:aws:elasticloadbalancing:ap-northeast-1:204681964164:targetgroup/test/0000000000000000"
    certificate_arn    = "arn:aws:acm:ap-northeast-1:204681964164:certificate/00000000-0000-0000-0000-000000000000"
    zone_id            = "Z0000000000000"
    api_domain         = "api.chatroomblog.com"
  }
}

run "closed_has_no_billable_runtime" {
  command = plan
  variables { enabled = false }
  assert {
    condition     = length(aws_lb.app) == 0 && length(aws_nat_gateway.app) == 0 && length(aws_eip.nat) == 0 && length(aws_route.nat) == 0 && length(aws_route53_record.api) == 0
    error_message = "Closed hours must remove ALB, NAT, EIP, route and API alias."
  }
}

run "open_has_one_public_nat_and_eip" {
  command = plan
  variables { enabled = true }
  assert {
    condition     = length(aws_lb.app) == 1 && length(aws_nat_gateway.app) == 1 && length(aws_eip.nat) == 1 && length(aws_route.nat) == 1 && aws_nat_gateway.app[0].connectivity_type == "public" && aws_nat_gateway.app[0].subnet_id == var.config.nat_subnet_id
    error_message = "Use one ALB, one Public NAT, one EIP and one private egress route."
  }
}

# This apply is entirely simulated by mock_provider; it never calls AWS.
# Keep mock state between these runs to exercise the open -> closed transition.
run "simulate_open_state" {
  command = apply
  variables { enabled = true }
}

run "closing_removes_previously_created_runtime" {
  command = plan
  variables { enabled = false }
  assert {
    condition     = length(aws_lb.app) == 0 && length(aws_lb_listener.http) == 0 && length(aws_lb_listener.https) == 0 && length(aws_nat_gateway.app) == 0 && length(aws_eip.nat) == 0 && length(aws_route.nat) == 0 && length(aws_route53_record.api) == 0
    error_message = "After opening, the closing plan must remove every daily resource including the EIP."
  }
}

run "shutdown_first_removes_nat_and_retains_eip" {
  command = apply
  variables {
    enabled        = false
    retain_nat_eip = true
  }
  assert {
    condition     = length(aws_nat_gateway.app) == 0 && length(aws_eip.nat) == 1 && length(aws_lb.app) == 0
    error_message = "First remove NAT and ALB while retaining the existing EIP."
  }
}

run "shutdown_then_releases_eip" {
  command = apply
  variables { enabled = false }
  assert {
    condition     = length(aws_eip.nat) == 0 && length(aws_nat_gateway.app) == 0
    error_message = "The final shutdown step must release the EIP."
  }
}
