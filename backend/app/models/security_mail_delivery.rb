class SecurityMailDelivery < ApplicationRecord
  belongs_to :email_action, optional: true
  belongs_to :login_event, optional: true
  validates :status, inclusion: { in: %w[pending sending sent failed skipped] }
  self.filter_attributes += [:token_digest]
end
