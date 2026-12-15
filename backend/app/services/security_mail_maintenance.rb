class SecurityMailMaintenance
  def self.run
    # usersには触れません。期限切れの仮登録と送信監査の保存期間だけを管理します。
    EmailAction.where(purpose: 'signup').where(updated_at: ...1.day.ago).delete_all
    EmailAction.where.not(purpose: 'signup').where(expires_at: ...Time.current).delete_all
    EmailAction.where(used_at: ...1.day.ago).delete_all
    SecurityRateLimit.where(window_start: ...2.days.ago).delete_all
    SecurityMailDelivery.where(status: 'sending', attempted_at: ...10.minutes.ago).update_all(status: 'failed', failure_class: 'InterruptedDelivery')
    SecurityMailDelivery.where(created_at: ...30.days.ago).delete_all
    LoginEvent.where(created_at: ...30.days.ago).delete_all
  end
end
