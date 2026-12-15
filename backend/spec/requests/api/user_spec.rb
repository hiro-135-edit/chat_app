# frozen_string_literal: true

# アカウント削除APIに、メール確認を経由しない要求の拒否を確認します。
require 'rails_helper'

RSpec.describe 'User Resource API', type: :request do
  # テスト用のパスワードとユーザーを用意します。let の値は必要になった時に作られます。
  let(:password) { 'password123' }
  let(:user) { create_confirmed_user(password:) }

  # 共有トークン・JSON形式・操作するユーザーIDを、Next.jsからの通信と同じヘッダーで渡します。
  let(:headers) do
    {
      'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN'),
      'Accept' => 'application/json',
      'X-User-Id' => user.id.to_s
    }
  end

  # 本人の正しいパスワードでも、メール確認前は削除されないことを確認します。
  it 'DELETE /api/user パスワードだけでは削除できない' do
    sign_in user

    delete '/api/user',
           params: { current_password: password },
           headers: headers,
           as: :json

    expect(response.status).to eq(409)
    expect(User.exists?(user.id)).to be(true)
  end
end
