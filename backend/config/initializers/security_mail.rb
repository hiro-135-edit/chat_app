Rails.application.configure do
  mode = ENV.fetch('MAIL_DELIVERY', Rails.env.test? ? 'test' : 'disabled')
  config.action_mailer.raise_delivery_errors = true
  config.action_mailer.logger = nil
  if mode == 'mailpit'
    config.action_mailer.perform_deliveries = true
    host = ENV.fetch('SMTP_ADDRESS', 'mailpit')
    raise 'Mailpit must be local' unless %w[mailpit localhost 127.0.0.1].include?(host)

    config.action_mailer.delivery_method = :smtp
    config.action_mailer.smtp_settings = { address: host, port: Integer(ENV.fetch('SMTP_PORT', '1025')), enable_starttls_auto: false, open_timeout: 5, read_timeout: 10 }
  elsif %w[ses ses_api].include?(mode)
    raise 'SES delivery is only available in production' unless Rails.env.production?

    public_url = URI.parse(ENV.fetch('APP_PUBLIC_URL'))
    raise 'SES requires an HTTPS application URL' unless public_url.is_a?(URI::HTTPS) && public_url.host && !public_url.userinfo && !public_url.query && !public_url.fragment

    raise 'MAIL_FROM required' if ENV.fetch('MAIL_FROM').blank?
    config.action_mailer.perform_deliveries = true
    if mode == 'ses_api'
      raise 'SES API requires the Tokyo region' unless ENV.fetch('AWS_REGION') == 'ap-northeast-1'

      config.action_mailer.delivery_method = :ses_v2
      config.action_mailer.ses_v2_settings = {
        region: 'ap-northeast-1', configuration_set_name: ENV.fetch('SES_CONFIGURATION_SET'),
        # ECSタスクロールの一時資格情報をSDKが取得します。送信結果不明時の二重送信を避けます。
        retry_mode: 'standard', max_attempts: 1, http_open_timeout: 5, http_read_timeout: 10
      }
    else
      address = ENV.fetch('SMTP_ADDRESS')
      raise 'SES regional SMTP endpoint required' unless address.match?(/\Aemail-smtp\.[a-z0-9-]+\.amazonaws\.com(?:\.cn)?\z/)

      config.action_mailer.delivery_method = :smtp
      config.action_mailer.smtp_settings = {
        address: address, port: Integer(ENV.fetch('SMTP_PORT', '587')), authentication: :login,
        user_name: ENV.fetch('SMTP_USERNAME'), password: ENV.fetch('SMTP_PASSWORD'),
        enable_starttls: true, openssl_verify_mode: 'peer', open_timeout: 5, read_timeout: 10
      }
    end
  elsif %w[test disabled].include?(mode)
    config.action_mailer.delivery_method = :test
  else
    raise 'Unknown MAIL_DELIVERY'
  end
end
