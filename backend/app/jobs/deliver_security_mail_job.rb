class DeliverSecurityMailJob < ApplicationJob
  self.log_arguments = false

  def perform(id)
    delivery = SecurityMailDelivery.find_by(id: id)
    return unless delivery

    claimed = delivery.with_lock do
      next false unless delivery.status == 'pending'

      delivery.update!(status: 'sending', attempted_at: Time.current)
      true
    end
    return unless claimed

    raise 'MailDeliveryDisabled' if ENV.fetch('MAIL_DELIVERY', Rails.env.test? ? 'test' : 'disabled') == 'disabled'

    message = message_for(delivery)
    if message
      message.deliver_now
      delivery.update!(status: 'sent', delivered_at: Time.current)
    else
      delivery.update!(status: 'skipped')
    end
  rescue StandardError => e
    delivery&.update_columns(status: 'failed', failure_class: e.class.name, updated_at: Time.current)
    # 例外メッセージやSMTPレスポンスには宛先が含まれ得るため、種類と内部IDだけを記録します。
    Rails.logger.error("security_mail_failed delivery_id=#{id} error_class=#{e.class.name}")
  end

  private

  def message_for(delivery)
    if (action = delivery.email_action)
      return unless action.active? && action.token_digest == delivery.token_digest

      # 照合済みの内容をそのまま渡し、再送後の新しいトークンを旧依頼で送信しません。
      case action.purpose
      when 'delete_account' then SecurityMailer.deletion(action)
      when 'signup' then SecurityMailer.signup(action)
      when 'email_change_approval', 'email_change_verification', 'password_change'
        SecurityMailer.account_change(action)
      end
    elsif (event = delivery.login_event)
      return unless event.user.deliverable_email?

      SecurityMailer.login_notification(event)
    end
  end
end
