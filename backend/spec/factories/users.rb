# spec/factories/users.rb

# テスト用レコードの作り方（デフォルト値）を定義

# FactoryBotはテストデータの作り方を登録する仕組みです。:user を指定すると以下の初期値を使います。
FactoryBot.define do
  factory :user do
    # 呼び出すたびにランダムなメールを作り、別のテスト用ユーザーとの重複を避けます。
    sequence(:email) { ['test-', SecureRandom.hex(6), '@example.com'].join }
    # 有効なパスワード・確認済み日時・表示名を、ユーザー作成時の既定値にします。
    password { 'Password1234' }
    confirmed_at { Time.current }
    name { 'TestUser' }
  end
end
