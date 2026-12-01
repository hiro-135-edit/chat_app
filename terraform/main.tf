terraform {
  required_version = "= 1.17.2"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "= 6.74.0"
    }
  }
}

provider "aws" {
  region              = "ap-northeast-1"
  allowed_account_ids = [var.aws_account_id]
}

data "aws_vpcs" "existing" {}

output "vpc_ids" {
  value = data.aws_vpcs.existing.ids
}
