# メール確認前の情報をusersから分離します。nonceだけではリンクを再現できません。
class EmailAction < ApplicationRecord
  belongs_to :user, optional: true
  has_many :security_mail_deliveries, dependent: :delete_all
  ADDRESS_CHANGES = %w[email_change_approval email_change_verification].freeze
  ACCOUNT_ACTIONS = (ADDRESS_CHANGES + %w[password_change delete_account]).freeze
  PURPOSES = (ACCOUNT_ACTIONS + %w[signup oauth_setup]).freeze
  # 登録・アドレス変更・パスワード変更のメール確認。再送・削除・OAuth準備の期限とは別です。
  VERIFICATION_TTL = 10.minutes
  validates :purpose, inclusion: { in: PURPOSES }
  self.filter_attributes += %i[email original_email encrypted_password nonce token_digest]

  def self.secret
    value = ENV.fetch('EMAIL_TOKEN_SECRET')
    raise 'EMAIL_TOKEN_SECRET must contain at least 32 bytes' if value.bytesize < 32

    value
  end

  def self.normalize(email)
    email.to_s.strip.downcase
  end

  def self.synchronize(scope)
    transaction do
      # 同じメール・操作を別プロセスで同時に扱っても、発行と消費を直列化します。
      key = Digest::SHA256.hexdigest(scope).first(15).to_i(16)
      connection.execute("SELECT pg_advisory_xact_lock(#{key})")
      yield
    end
  end

  def self.issue!(purpose:, scope:, ttl:, attributes: {})
    synchronize(scope) do
      action = find_or_initialize_by(scope_key: Digest::SHA256.hexdigest(scope))
      action.assign_attributes(attributes.merge(purpose: purpose, nonce: SecureRandom.hex(32), used_at: nil, expires_at: ttl.from_now))
      action.save!
      action.update!(token_digest: Digest::SHA256.hexdigest(action.raw_token))
      SecurityMailDelivery.create!(email_action: action, token_digest: action.token_digest, dedupe_key: "action:#{action.token_digest}") unless purpose == 'oauth_setup'
      action
    end
  end

  def self.issue_address_change!(user, email, purpose:)
    issue!(purpose: purpose, scope: "change:#{user.id}", ttl: VERIFICATION_TTL,
           attributes: { user_id: user.id, email: email, original_email: user.email, name: user.name })
  end

  def raw_token
    raise 'Consumed email action' unless nonce

    signature = OpenSSL::HMAC.hexdigest('SHA256', self.class.secret, "#{purpose}:#{id}:#{nonce}")
    "#{id}.#{signature}"
  end

  def active?
    used_at.nil? && expires_at > Time.current
  end

  # ロック取得前に別の処理がトークンを更新・消費した場合も、再読込した行で判定します。
  def matches?(token)
    active? && token_digest.present? &&
      ActiveSupport::SecurityUtils.secure_compare(token_digest, Digest::SHA256.hexdigest(token))
  end

  def self.resolve(token, purpose:)
    return unless token.to_s.match?(/\A[1-9]\d{0,18}\.[a-f0-9]{64}\z/)

    action = find_by(id: token.split('.').first, purpose: purpose)
    action if action&.matches?(token)
  end

  def consume!
    update!(used_at: Time.current, nonce: nil, encrypted_password: nil)
  end
end
