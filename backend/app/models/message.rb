# frozen_string_literal: true

# app/models/message.rb

class Message < ApplicationRecord
  belongs_to :room
  belongs_to :user
  has_many :notifications, dependent: :delete_all
  after_create :notify_room_owner!

  def editable_by?(user)
    return false unless user
    return false unless user_id == user.id

    Time.current <= created_at + 1.hour
  end

  validates :body,
            presence: true,
            length: { minimum: 1, maximum: 500 }
  validate :body_not_blank_like

  private

  def notify_room_owner!
    return if room.user_id == user_id

    notifications.create!(recipient_id: room.user_id, actor_id: user_id, room: room)
  end

  def body_not_blank_like
    return if body.blank?

    return unless body.strip.empty?

    errors.add(:body, 'は空白以外の文字を入力してください')
  end
end

# unlessはRubyのifの逆の意味
