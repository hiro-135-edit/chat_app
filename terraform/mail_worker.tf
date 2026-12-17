# ワーカーの実行設定はpersistent Terraformで管理し、SSM経由でアプリCIへ渡します。
# イメージのdigestと共有の環境変数・secrets・ログ設定は、CIがRailsコンテナと揃えます。
# タスク定義のrevisionは引き続きアプリCIが発行し、Terraformとの二重管理を避けます。
locals {
  mail_worker = {
    name        = "mail-worker"
    essential   = true
    entryPoint  = ["bundle", "exec", "rails", "runner", "script/security_mail_worker.rb"]
    command     = []
    stopTimeout = 60
    dependsOn   = [{ containerName = "rails-api", condition = "HEALTHY" }]
    healthCheck = {
      command     = ["CMD", "ruby", "-e", "p='/tmp/security-mail-worker-heartbeat'; exit(File.exist?(p) && Time.now - File.mtime(p) < 120 ? 0 : 1)"]
      interval    = 30
      timeout     = 5
      retries     = 3
      startPeriod = 60
    }
  }
}
