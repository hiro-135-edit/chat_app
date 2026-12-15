# frozen_string_literal: true

# Railsのテスト環境と、ユーザー作成などの共通ヘルパーを読み込みます。
require 'rails_helper'

# リクエストテスト：Railsへリクエストを送り、ルーティング・コントローラーを通した応答を確認します。
# describe は確認対象、context は条件のまとまり、it は個別の確認項目です。
RSpec.describe 'Rooms API', type: :request do
  describe 'GET /api/rooms' do
    it '未ログインは 401/403' do
      # このケースではログイン情報だけでなく共有トークンも送っていません。
      # 実際にはRails側の共有トークンチェックで拒否されます。Next.jsの公開一覧とは別の入口です。
      get '/api/rooms', as: :json
      # expect は期待結果との比較です。認証・権限エラーの401または403なら成功とします。
      expect([401, 403]).to include(response.status)
    end

    context 'ログイン済み' do
      # let は値が必要になった時に作成し、そのテスト内で再利用します。ユーザーはテスト用DBに保存されます。
      let(:user) { create_confirmed_user }
      # Next.jsからの通信を想定し、共有トークン・JSON指定・ユーザーIDをヘッダーに設定します。
      let(:headers) do
        {
          'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN'),
          'Accept' => 'application/json',
          'X-User-Id' => user.id.to_s
        }
      end
      it '200' do
        # 用意したヘッダーで一覧を取得し、200（成功）が返ることを確認します。
        get '/api/rooms', headers: headers, as: :json
        expect(response).to have_http_status(:ok)
      end
    end
  end

  describe 'POST /api/rooms' do
    context 'ログイン済み' do
      # ルームの作成者と、Next.jsからのリクエストを再現するヘッダーを用意します。
      let(:user) { create_confirmed_user }
      let(:headers) do
        {
          'X-BFF-Token' => ENV.fetch('BFF_SHARED_TOKEN'),
          'Accept' => 'application/json',
          'X-User-Id' => user.id.to_s
        }
      end
      it '作成成功は 200/201' do
        # タイトルと作成者IDをJSONで送り、200（成功）または201（作成成功）を確認します。
        # このケースで比較するのはステータスで、保存内容の詳細までは確認していません。
        post '/api/rooms', params: { title: 'hello', user_id: user.id }, headers: headers, as: :json
        expect([200, 201]).to include(response.status)
        # 作成者IDをテスト実行時のログに出します。この行自体は合否の判定ではありません。
        puts user.id
      end
    end
  end
end
