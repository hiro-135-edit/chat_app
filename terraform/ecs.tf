resource "aws_ecs_cluster" "main" {
  name = "chatapp-ecs"
  configuration {
    execute_command_configuration { logging = "DEFAULT" }
  }
  setting {
    name  = "containerInsights"
    value = "disabled"
  }
  lifecycle { prevent_destroy = true }
}

resource "aws_ecs_cluster_capacity_providers" "main" {
  cluster_name       = aws_ecs_cluster.main.name
  capacity_providers = ["FARGATE", "FARGATE_SPOT"]
}

resource "aws_ecs_service" "main" {
  name                    = "nginx-task-service-vsvl6nbk"
  cluster                 = aws_ecs_cluster.main.id
  task_definition         = var.initial_task_definition_arn
  desired_count           = 0
  enable_execute_command  = false
  enable_ecs_managed_tags = true
  capacity_provider_strategy {
    capacity_provider = "FARGATE"
    weight            = 1
  }
  network_configuration {
    subnets          = [aws_subnet.main["public_a"].id]
    security_groups  = [aws_security_group.main["ecs"].id]
    assign_public_ip = true
  }
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  # No ALB is required to create/retain this zero-task service.
  # The controller owns desired_count + attachments; app CI owns task_definition.
  lifecycle {
    prevent_destroy = true
    ignore_changes  = [desired_count, task_definition, load_balancer, health_check_grace_period_seconds]
  }
}

resource "aws_cloudwatch_log_group" "app" {
  name              = "/ecs/nginx-task"
  retention_in_days = 7
  lifecycle { prevent_destroy = true }
}

resource "aws_lb_target_group" "app" {
  name                 = "nginx-target"
  port                 = 80
  protocol             = "HTTP"
  target_type          = "ip"
  vpc_id               = aws_vpc.main.id
  deregistration_delay = 30
  health_check {
    path                = "/health/ready"
    port                = "traffic-port"
    protocol            = "HTTP"
    matcher             = "200"
    interval            = 30
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 2
  }
  lifecycle { prevent_destroy = true }
}
