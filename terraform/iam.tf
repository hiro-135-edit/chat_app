locals {
  task_trust = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole" }]
  })
}

resource "aws_iam_role" "execution" {
  name               = "chatapp-task-execution"
  assume_role_policy = local.task_trust
  lifecycle { prevent_destroy = true }
}

resource "aws_iam_role" "task" {
  name               = "chatapp-task"
  assume_role_policy = local.task_trust
  lifecycle { prevent_destroy = true }
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "secrets" {
  name = "read-app-parameters"
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [{
      Effect   = "Allow", Action = ["ssm:GetParameters"]
      Resource = ["arn:aws:ssm:ap-northeast-1:${var.aws_account_id}:parameter/chatapp/secrets/*"]
    }]
  })
}
