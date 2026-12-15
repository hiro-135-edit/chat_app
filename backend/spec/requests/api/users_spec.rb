# frozen_string_literal: true

# プロフィール更新APIへリクエストを送り、既存のステータス条件を確認します。
require 'rails_helper'

RSpec.describe 'Users API', type: :request do
  # 確認済みユーザーと、共有トークン・ユーザーID付きのヘッダーを用意します。
  let(:user) { create_confirmed_user }
  let(:headers) do
    {
      'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN'),
      'Accept' => 'application/json',
      'X-User-Id' => user.id.to_s
    }
  end

  # ログイン後、user の中に名前を入れる形式で送信します。200（成功）か422（入力エラー）を許容するテストです。
  # 更新内容が保存されることまでは、このケースでは確認していません。
  it 'PATCH /api/users/:id ログイン済みは 200/422' do
    sign_in user
    patch "/api/users/#{user.id}", params: { user: { name: 'test_user' } }, headers: headers, as: :json
    expect([200, 422]).to include(response.status)
  end
end
