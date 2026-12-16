class EmailRegistration
  class InvalidToken < StandardError; end

  def initialize(name:, email:, password:)
    @user = User.new(name: name.strip, email: email, password: password)
  end

  def validation_errors
    user = @user
    user.valid?
    errors = user.errors.details.flat_map do |field, details|
      details.filter_map { |detail| "#{field}_#{detail[:error]}" unless detail[:error] == :taken }
    end
    errors << 'email_invalid' unless User.mailbox?(user.email)
    errors << 'name_blank' if user.name.blank?
    errors << 'name_too_long' if user.name.to_s.length > 100
    errors.uniq
  end

  def request
    email = @user.email
    EmailAction.synchronize("signup:#{email}") do
      next if User.where('lower(email) = ?', email).exists?

      EmailAction.issue!(purpose: 'signup', scope: "signup:#{email}", ttl: EmailAction::VERIFICATION_TTL,
                         attributes: { email: email, name: @user.name, encrypted_password: @user.encrypted_password, provider: nil, provider_uid: nil })
    end
  end

  def self.resend(email)
    email = EmailAction.normalize(email)
    EmailAction.synchronize("signup:#{email}") do
      action = EmailAction.find_by(scope_key: Digest::SHA256.hexdigest("signup:#{email}"), purpose: 'signup')
      return unless action && action.used_at.nil? && action.updated_at > 1.day.ago && action.encrypted_password.present?
      return if User.where('lower(email) = ?', email).exists?

      EmailAction.issue!(purpose: 'signup', scope: "signup:#{email}", ttl: 5.minutes,
                         attributes: action.attributes.slice('email', 'name', 'encrypted_password', 'provider', 'provider_uid'))
    end
  end

  def self.confirm(token)
    action = EmailAction.resolve(token, purpose: 'signup')
    raise InvalidToken unless action

    EmailAction.synchronize("signup:#{action.email}") do
      action.lock!
      raise InvalidToken unless action.matches?(token)
      raise InvalidToken if User.where('lower(email) = ?', action.email).exists?

      user = User.new(name: action.name, email: action.email, password: "Aa1#{SecureRandom.hex(32)}", email_verified_at: Time.current)
      # 入力検証済みのbcryptハッシュを引き継ぎ、元のパスワードは復元しません。
      user.encrypted_password = action.encrypted_password
      user.save!
      Identity.create!(user: user, provider: action.provider, uid: action.provider_uid) if action.provider.present?
      action.consume!
      user
    end
  rescue ActiveRecord::RecordNotUnique, ActiveRecord::RecordInvalid, ActiveRecord::RecordNotFound
    raise InvalidToken
  end
end
