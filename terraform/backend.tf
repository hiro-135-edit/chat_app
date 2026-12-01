# Copy to backend.tf ONLY in the approved state migration step.
terraform {
  backend "s3" {}
}
