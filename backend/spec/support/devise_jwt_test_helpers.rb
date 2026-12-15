# spec/support/devise_jwt_test_helpers.rb
# テストでユーザーのJWT（署名付きの認証情報）を発行し、HTTPヘッダーへ入れる機能を読み込みます。
require 'devise/jwt/test_helpers'

module DeviseJwtTestHelpers
  # 指定ユーザーの認証ヘッダーとJSONの応答指定をまとめて作ります。
  def jwt_headers_for(user)
    Devise::JWT::TestHelpers.auth_headers({ 'Accept' => 'application/json' }, user)
  end
end

RSpec.configure do |config|
  # リクエストテストから jwt_headers_for を呼べるように登録します。
  config.include DeviseJwtTestHelpers, type: :request
end
