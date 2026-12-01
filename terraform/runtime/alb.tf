resource "aws_lb" "app" {
  count                      = var.enabled ? 1 : 0
  name                       = "ecs-alb"
  internal                   = false
  load_balancer_type         = "application"
  subnets                    = var.config.public_subnet_ids
  security_groups            = [var.config.alb_sg_id]
  enable_deletion_protection = false
}

resource "aws_lb_listener" "http" {
  count             = var.enabled ? 1 : 0
  load_balancer_arn = aws_lb.app[0].arn
  port              = 80
  protocol          = "HTTP"
  default_action {
    type = "redirect"
    redirect {
      port        = "443"
      protocol    = "HTTPS"
      status_code = "HTTP_301"
    }
  }
}

resource "aws_lb_listener" "https" {
  count             = var.enabled ? 1 : 0
  load_balancer_arn = aws_lb.app[0].arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.config.certificate_arn
  default_action {
    type             = "forward"
    target_group_arn = var.config.target_group_arn
  }
}
