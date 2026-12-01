output "state_bucket" { value = aws_s3_bucket.state.id }
output "github_roles" { value = { for name, role in aws_iam_role.github : name => role.arn } }
