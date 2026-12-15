# frozen_string_literal: true

require 'securerandom'

# Rails APIのテストで繰り返し使う、ヘッダーとユーザーの準備処理です。
module RequestHelpers
  # JSONの送受信指定と共有トークンをまとめ、extra でユーザーIDなどを追加・上書きできます。
  def json_headers(extra = {})
    {
      'ACCEPT' => 'application/json',
      'CONTENT_TYPE' => 'application/json',
      'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN')
    }.merge(extra)
  end
end

# 確認済みのユーザーをテスト用DBへ保存します。メールはランダムにして重複を避けます。
def create_confirmed_user(password: 'Password1234')
  user = User.new(
    name: 'TestUser',
    email: ['test-', SecureRandom.hex(6), '@example.com'].join,
    password: password,
    password_confirmation: password
  )
  # confirmable有り/無しの両対応
  # メール確認機能がある場合は確認済みにし、各テストで確認メールの操作が不要になるようにします。
  user.skip_confirmation! if user.respond_to?(:skip_confirmation!)
  user.confirmed_at = Time.current if user.respond_to?(:confirmed_at=) && user.confirmed_at.nil?

  # 保存できなければ入力エラーを明示して中断し、無効なユーザーのままテストを続けないようにします。
  user.save || raise("User invalid: #{user.errors.full_messages.join(', ')}")
  user
end

RSpec.configure do |config|
  # リクエストテストで json_headers を直接使えるように登録します。
  config.include RequestHelpers, type: :request
end
