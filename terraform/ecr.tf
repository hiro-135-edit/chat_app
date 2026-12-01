resource "aws_ecr_repository" "app" {
  for_each             = toset(["rails-api", "nginx"])
  name                 = each.value
  image_tag_mutability = "MUTABLE"
  force_delete         = false
  lifecycle { prevent_destroy = true }
}
# Image expiry is deliberately not automatic: the pending release may be old.
