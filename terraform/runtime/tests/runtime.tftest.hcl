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
    aws_account_id    = "204681964164"
    vpc_id            = "vpc-00000000000000001"
    public_subnet_ids = ["subnet-00000000000000001", "subnet-00000000000000002"]
    alb_sg_id         = "sg-00000000000000001"
    target_group_arn  = "arn:aws:elasticloadbalancing:ap-northeast-1:204681964164:targetgroup/test/0000000000000000"
    certificate_arn   = "arn:aws:acm:ap-northeast-1:204681964164:certificate/00000000-0000-0000-0000-000000000000"
    zone_id           = "Z0000000000000"
    api_domain        = "api.chatroomblog.com"
  }
}

run "closed_has_no_billable_runtime" {
  command = plan
  variables { enabled = false }
  assert {
    condition     = length(aws_lb.app) == 0 && length(aws_route53_record.api) == 0
    error_message = "Closed hours must remove ALB, listeners and API alias."
  }
}

run "open_has_alb_and_listeners" {
  command = plan
  variables { enabled = true }
  assert {
    condition     = length(aws_lb.app) == 1 && length(aws_lb_listener.http) == 1 && length(aws_lb_listener.https) == 1 && length(aws_route53_record.api) == 1
    error_message = "Use one ALB, two listeners and one API alias."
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
    condition     = length(aws_lb.app) == 0 && length(aws_lb_listener.http) == 0 && length(aws_lb_listener.https) == 0 && length(aws_route53_record.api) == 0
    error_message = "After opening, the closing plan must remove every daily resource including both listeners."
  }
}
