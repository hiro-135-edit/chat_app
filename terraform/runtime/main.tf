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

variable "retain_nat_eip" {
  description = "Shutdown intermediate step only: remove NAT first, then refresh and release its EIP."
  type        = bool
  default     = false
}

variable "config" {
  type = object({
    aws_account_id     = string
    vpc_id             = string
    public_subnet_ids  = list(string)
    app_subnet_id      = string
    alb_sg_id          = string
    app_route_table_id = string
    nat_subnet_id      = string
    target_group_arn   = string
    certificate_arn    = string
    zone_id            = string
    api_domain         = string
  })
}

variable "adopt_legacy_nat_route" {
  description = "One-time approved import of the existing blackhole route. Never enable in daily automation."
  type        = bool
  default     = false
  validation {
    condition     = !var.adopt_legacy_nat_route || var.enabled
    error_message = "Legacy route adoption requires enabled=true. Use only for the initial reviewed import."
  }
}
