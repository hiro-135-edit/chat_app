# frozen_string_literal: true

# Railsのテスト環境と、ユーザー作成・ログインの共通ヘルパーを読み込みます。
require 'rails_helper'

# 実際のRailsのリクエスト処理を通し、メッセージ投稿APIの応答を確認します。
RSpec.describe 'Messages API', type: :request do
  # let は必要になった時に値を作ります。投稿者と投稿先ルームをテスト用DBに用意します。
  let(:user) { create_confirmed_user }
  let(:room) { Room.create!(title: 'room', user: user) }
  # 共有トークンはNext.jsからの通信確認、ユーザーIDは操作するユーザーを伝える情報です。
  let(:headers) do
    {
      'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN'),
      'X-User-Id' => user.id.to_s,
      'Accept' => 'application/json'
    }
  end

  it 'POST /api/rooms/:room_id/messages 作成成功は 200/201' do
    # 準備：Deviseのテスト用ヘルパーで、リクエストをログイン済みの状態にします。
    sign_in user
    # 実行：URLで投稿先ルームを指定し、投稿者IDと本文をJSONで送ります。
    post "/api/rooms/#{room.id}/messages", params: { user_id: user.id, body: 'おすおすw' }, headers: headers, as: :json
    # 確認：200（成功）か201（作成成功）を期待します。本文の保存内容までは比較していません。
    expect([200, 201]).to include(response.status)
  end
end
