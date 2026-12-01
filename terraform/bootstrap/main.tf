terraform {
  required_version = "= 1.17.2"
  required_providers {
    aws = { source = "hashicorp/aws", version = "= 6.74.0" }
  }
}

variable "aws_account_id" { default = "204681964164" }
variable "github_repository" { default = "hiro-135-edit/chat_app" }
variable "state_bucket" { default = "chatapp-tfstate-204681964164-ap-northeast-1" }
provider "aws" {
  region              = "ap-northeast-1"
  allowed_account_ids = [var.aws_account_id]
}


locals { state_bucket_arn = "arn:aws:s3:::${var.state_bucket}" }
