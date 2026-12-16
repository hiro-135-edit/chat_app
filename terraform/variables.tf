variable "aws_account_id" {
  type    = string
  default = "204681964164"
}

variable "production_email_enabled" {
  description = "SESのドメイン認証とサンドボックス解除が完了してから有効にします。"
  type        = bool
  default     = false
}

variable "restore_snapshot_identifier" {
  description = "Original snapshot is never modified. Supply the approved upgraded COPY identifier."
  type        = string
  validation {
    condition     = length(var.restore_snapshot_identifier) > 0 && var.restore_snapshot_identifier != "chat-app-db-snapshot"
    error_message = "復元には元スナップショットではなく、承認済みのコピーを指定してください。"
  }
}

variable "postgres_engine_version" {
  type    = string
  default = "17.12"
}

variable "initial_task_definition_arn" {
  description = "Bootstrap only; subsequent revisions belong to the application CI."
  type        = string
  default     = "arn:aws:ecs:ap-northeast-1:204681964164:task-definition/chatapp:2"
}

variable "import_existing" {
  description = "Existing account adoption=true. A genuinely new environment must use false."
  type        = bool
  default     = true
}
