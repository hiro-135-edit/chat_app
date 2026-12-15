# frozen_string_literal: true

class Notification < ApplicationRecord
  belongs_to :recipient, class_name: 'User'
  belongs_to :actor, class_name: 'User'
  belongs_to :room
  belongs_to :message
  scope :unread, -> { where(read_at: nil) }
end
