# frozen_string_literal: true

# JWT付きのリクエストヘッダーを作る共通処理です。
module JwtHelpers
  # 指定したユーザーの認証情報をヘッダーに追加します。追加のヘッダーも引数で渡せます。
  def jwt_headers(user, headers = { 'Accept' => 'application/json' })
    Devise::JWT::TestHelpers.auth_headers(headers, user)
  end
end

RSpec.configure do |config|
  # リクエストテストでこの補助メソッドを使えるようにします。
  config.include JwtHelpers, type: :request
end
