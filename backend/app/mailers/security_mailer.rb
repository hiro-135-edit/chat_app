class SecurityMailer < ActionMailer::Base
  default from: -> { ENV.fetch('MAIL_FROM', 'ツナガル <noreply@tsunagaru.test>') }
  layout 'security_mailer'

  def signup(action)
    @action = action
    @heading = 'メールアドレスを確認してください'
    @button = '登録を完了する'
    @description = 'ツナガルへの登録を受け付けました。以下のリンクからメールアドレスを確認してください。'
    @url = action_url('signup')
    @minutes = ((@action.expires_at - @action.updated_at) / 60).round
    mail(to: @action.email, subject: "【ツナガル】#{@heading}")
  end

  def account_change(action)
    @action = action
    @minutes = ((@action.expires_at - @action.updated_at) / 60).round
    case action.purpose
    when 'email_change_approval'
      recipient = action.original_email
      @heading = 'メールアドレス変更の承認'
      @description = "変更先は #{action.email} です。ご自身で申請した場合のみ承認してください。承認後、変更先に確認メールを送信します。"
      @button = '変更先を承認する画面へ'
      @url = action_url('approve')
    when 'email_change_verification'
      recipient = action.email
      @heading = '新しいメールアドレスの確認'
      @description = '変更前のメールアドレスでログインし、以下のリンクから変更を確定してください。'
      @button = 'メールアドレスの変更を確認する'
      @url = action_url('change')
    when 'password_change'
      recipient = action.original_email
      @heading = 'パスワード変更の確認'
      @description = 'ご自身でパスワード変更を申請した場合のみ、以下のリンクから確定してください。確定するまで現在のパスワードを使用できます。'
      @button = 'パスワードの変更を確認する'
      @url = action_url('password')
    else
      raise ArgumentError, 'Invalid account change'
    end
    mail(to: recipient, subject: "【ツナガル】#{@heading}", template_name: 'signup')
  end

  def deletion(action)
    @action = action
    @heading = 'アカウント削除の確認'
    @button = '削除内容を確認する'
    @url = action_url('delete')
    @minutes = ((@action.expires_at - @action.updated_at) / 60).round
    mail(to: @action.email, subject: '【ツナガル】アカウント削除の確認')
  end

  def login_notification(event)
    @event = event
    @heading = '新しいログインがありました'
    @method = { 'credentials' => 'メールアドレスとパスワード', 'google' => 'Google', 'twitter' => 'X' }.fetch(@event.login_method)
    @settings_url = "#{public_url}/profile"
    mail(to: @event.user.email, subject: '【ツナガル】ログインのお知らせ')
  end

  private

  def public_url
    value = ENV.fetch('APP_PUBLIC_URL', 'https://localhost:8443').delete_suffix('/')
    uri = URI.parse(value)
    raise 'Invalid APP_PUBLIC_URL' unless %w[https http].include?(uri.scheme) && uri.host && !uri.userinfo && !uri.query && !uri.fragment

    value
  end

  def action_url(purpose)
    # URLフラグメントはHTTPリクエストやアクセスログ、Refererに送られません。
    "#{public_url}/auth/verify#purpose=#{purpose}&token=#{@action.raw_token}"
  end
end
