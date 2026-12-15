# frozen_string_literal: true

# app/models/user.rb
class User < ApplicationRecord
  devise :database_authenticatable, :registerable,
         :validatable,
         :jwt_authenticatable, jwt_revocation_strategy: Devise::JWT::RevocationStrategies::Null

  has_many :rooms, dependent: :destroy # 作成したルーム
  has_many :identities, dependent: :destroy # Auth関連のデータ
  has_many :messages, dependent: :destroy # 送信したメッセージ
  has_many :bookmarks, dependent: :delete_all
  has_many :room_visits, dependent: :delete_all
  has_many :notifications, foreign_key: :recipient_id, inverse_of: :recipient, dependent: :delete_all
  has_many :sent_notifications, class_name: 'Notification', foreign_key: :actor_id, inverse_of: :actor, dependent: :delete_all

  has_many :login_events, dependent: :destroy
  has_many :email_actions, dependent: :delete_all

  def self.mailbox?(address)
    address.is_a?(String) && address.bytesize <= 254 && address.match?(URI::MailTo::EMAIL_REGEXP) &&
      !address.downcase.end_with?('@example.invalid')
  end

  def deliverable_email?
    self.class.mailbox?(email)
  end

  def jwt_subject
    id.to_s
  end
  validate :password_complexity

  private

  def password_complexity
    return if password.blank? # 未入力時（更新時など）はここでスキップ
    return if password =~ /\A(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d]{8,}\z/

    errors.add(:password, :complexity_invalid)
  end
end

#  has_manyは複数のモデルを持てるようにする
#  dependent: :destroyは親レコードを何かした時に子レコードにも作用を施す(ependent: :destroyなら親レコードが削除されたら子レコードも削除される)
