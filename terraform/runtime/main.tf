terraform {
  required_version = "= 1.17.2"
  backend "s3" {}
  required_providers {
    aws = { source = "hashicorp/aws", version = "= 6.74.0" }
  }
}

provider "aws" {
  region              = "ap-northeast-1"
  allowed_account_ids = [var.config.aws_account_id]
  default_tags {
    tags = { Project = "chatapp", Lifecycle = "runtime" }
  }
}

variable "enabled" {
  description = "false plans deletion of runtime resources only."
  type        = bool
  default     = false
}

variable "config" {
  type = object({
    aws_account_id    = string
    vpc_id            = string
    public_subnet_ids = list(string)
    alb_sg_id         = string
    target_group_arn  = string
    certificate_arn   = string
    zone_id           = string
    api_domain        = string
  })
}
