require 'rails_helper'

RSpec.describe 'Production SES delivery' do
  around do |example|
    keys = %w[MAIL_FROM APP_PUBLIC_URL MAIL_DELIVERY AWS_REGION SES_CONFIGURATION_SET]
    original = ENV.to_h.slice(*keys)
    ENV['MAIL_FROM'] = 'ツナガル <noreply@chatroomblog.com>'
    ENV['APP_PUBLIC_URL'] = 'https://chatroomblog.com'
    ENV['AWS_REGION'] = 'ap-northeast-1'
    ENV['SES_CONFIGURATION_SET'] = 'chatapp-transactional'
    example.run
  ensure
    keys.each { |key| original.key?(key) ? ENV[key] = original[key] : ENV.delete(key) }
  end

  it 'registers the official SES v2 Action Mailer adapter' do
    expect(ActionMailer::Base.delivery_methods[:ses_v2]).to eq(Aws::ActionMailer::SESV2::Mailer)
  end

  def configuration(mode, environment = 'production')
    ENV['MAIL_DELIVERY'] = mode
    settings = ActiveSupport::OrderedOptions.new
    app = Object.new
    app.define_singleton_method(:config) { Struct.new(:action_mailer).new(settings) }
    app.define_singleton_method(:configure) { |&block| instance_eval(&block) }
    allow(Rails).to receive(:application).and_return(app)
    allow(Rails).to receive(:env).and_return(ActiveSupport::StringInquirer.new(environment))
    load File.expand_path('../../config/initializers/security_mail.rb', __dir__)
    settings
  end

  it 'uses IAM credentials with bounded timeouts and no automatic retries' do
    settings = configuration('ses_api')
    expect(settings.delivery_method).to eq(:ses_v2)
    expect(settings.perform_deliveries).to be(true)
    expect(settings.ses_v2_settings).to eq(region: 'ap-northeast-1', configuration_set_name: 'chatapp-transactional',
                                          retry_mode: 'standard', max_attempts: 1, http_open_timeout: 5, http_read_timeout: 10)
  end

  it 'refuses SES outside production' do
    expect { configuration('ses_api', 'test') }.to raise_error(/only available in production/)
  end

  it 'rejects a non-Tokyo region and an insecure application URL' do
    ENV['AWS_REGION'] = 'us-east-1'
    expect { configuration('ses_api') }.to raise_error(/Tokyo region/)
    ENV['AWS_REGION'] = 'ap-northeast-1'
    ENV['APP_PUBLIC_URL'] = 'http://chatroomblog.com'
    expect { configuration('ses_api') }.to raise_error(/HTTPS application URL/)
  end

  it 'preserves local Mailpit delivery' do
    settings = configuration('mailpit', 'development')
    expect(settings.delivery_method).to eq(:smtp)
    expect(settings.smtp_settings[:address]).to eq(ENV.fetch('SMTP_ADDRESS', 'mailpit'))
  end

  %w[signup email_change_approval email_change_verification password_change delete_account login].each do |purpose|
    it "delivers #{purpose} through the real adapter using a stubbed AWS client" do
      user = create_confirmed_user
      client = Aws::SESV2::Client.new(region: 'ap-northeast-1', stub_responses: true)
      allow(Aws::SESV2::Client).to receive(:new).and_return(client)
      allow(SecurityMailer).to receive(:delivery_method).and_return(:ses_v2)
      allow(SecurityMailer).to receive(:ses_v2_settings).and_return(configuration_set_name: 'chatapp-transactional')
      if purpose == 'login'
        event = user.login_events.create!(event_id: SecureRandom.uuid, login_method: 'credentials', occurred_at: Time.current)
        delivery = SecurityMailDelivery.create!(login_event: event, dedupe_key: "login:#{event.event_id}")
      else
        action = EmailAction.issue!(purpose: purpose, scope: "ses-test:#{purpose}:#{user.id}", ttl: purpose == 'delete_account' ? 15.minutes : 10.minutes,
                                    attributes: { user: user, email: user.email, original_email: user.email, name: user.name })
        delivery = action.security_mail_deliveries.last
      end
      ENV['MAIL_DELIVERY'] = 'ses_api'
      DeliverSecurityMailJob.perform_now(delivery.id)
      DeliverSecurityMailJob.perform_now(delivery.id)
      expect(delivery.reload.status).to eq('sent')
      expect(client.api_requests.length).to eq(1)
      request = client.api_requests.first
      expect(request[:operation_name]).to eq(:send_email)
      expect(request[:params][:configuration_set_name]).to eq('chatapp-transactional')
      expect(request[:params][:destination][:to_addresses]).to eq([user.email])
      message = Mail.read_from_string(request[:params][:content][:raw][:data])
      expect(message.from).to eq(['noreply@chatroomblog.com'])
      expect(message.text_part.body.decoded).to include('https://chatroomblog.com/')
      expect(message.text_part.body.decoded).not_to include('localhost')
    end
  end

  it 'records SES rejection without logging secrets or resending the same request' do
    action = EmailAction.issue!(purpose: 'signup', scope: 'ses-rejection', ttl: 10.minutes,
                                attributes: { email: 'recipient@example.test', name: 'Recipient' })
    delivery = action.security_mail_deliveries.last
    client = Aws::SESV2::Client.new(region: 'ap-northeast-1', stub_responses: { send_email: 'MessageRejected' })
    allow(Aws::SESV2::Client).to receive(:new).and_return(client)
    allow(SecurityMailer).to receive(:delivery_method).and_return(:ses_v2)
    allow(SecurityMailer).to receive(:ses_v2_settings).and_return({})
    ENV['MAIL_DELIVERY'] = 'ses_api'
    2.times { DeliverSecurityMailJob.perform_now(delivery.id) }
    expect(delivery.reload.status).to eq('failed')
    expect(delivery.failure_class).to eq('Aws::SESV2::Errors::MessageRejected')
    expect(client.api_requests.length).to eq(1)
  end
end
