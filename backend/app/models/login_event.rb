class LoginEvent < ApplicationRecord
  belongs_to :user
  has_one :security_mail_delivery, dependent: :delete
  validates :event_id, format: { with: /\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i }
  validates :login_method, inclusion: { in: %w[credentials google twitter] }
end
