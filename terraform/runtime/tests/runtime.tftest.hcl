# AWSの代わりに疑似データを返すため、このテストでは実際のクラウド資源を作成・削除しません。
mock_provider "aws" {
  # ALB（通信を振り分ける装置）の作成結果として使う、識別子やDNS名を固定します。
  mock_resource "aws_lb" {
    defaults = {
      arn      = "arn:aws:elasticloadbalancing:ap-northeast-1:204681964164:loadbalancer/app/ecs-alb/0000000000000000"
      dns_name = "ecs-alb.example.elb.amazonaws.com"
      zone_id  = "Z0000000000000"
    }
  }
}

variables {
  # 各テストで共有する疑似構成です。後のrun内では enabled だけを切り替えます。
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

# 停止状態の変更計画を作り、ALBとAPI用DNSレコードが0件になることを確認します。
run "closed_has_no_billable_runtime" {
  command = plan
  variables { enabled = false }
  assert {
    condition     = length(aws_lb.app) == 0 && length(aws_route53_record.api) == 0
    error_message = "Closed hours must remove ALB, listeners and API alias."
  }
}

# 稼働状態の変更計画では、ALB・HTTPの受付・HTTPSの受付・DNSレコードが各1件になることを確認します。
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
# 疑似環境へ稼働状態を適用し、その状態を次の停止計画に引き継ぎます。
run "simulate_open_state" {
  command = apply
  variables { enabled = true }
}

# 稼働後に停止へ戻した場合も、ALB・2つの受付・DNSレコードがすべて0件になることを確認します。
run "closing_removes_previously_created_runtime" {
  command = plan
  variables { enabled = false }
  assert {
    condition     = length(aws_lb.app) == 0 && length(aws_lb_listener.http) == 0 && length(aws_lb_listener.https) == 0 && length(aws_route53_record.api) == 0
    error_message = "After opening, the closing plan must remove every daily resource including both listeners."
  }
}
