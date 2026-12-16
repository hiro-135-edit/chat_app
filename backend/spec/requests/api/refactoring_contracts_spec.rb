# frozen_string_literal: true

# 内部の実装を整理しても、Rails APIの認証・応答形式・編集条件・DB取得回数が変わらないことを確認します。
require 'rails_helper'

RSpec.describe 'BFF API contracts', type: :request do
  # 時刻を固定して、編集可能な1時間の境界を実際に待たずに検証できるようにします。
  include ActiveSupport::Testing::TimeHelpers

  # 本人・別ユーザー・ルーム・投稿・共有トークン付きヘッダーを、各テストで必要な時に用意します。
  let(:user) { create_confirmed_user }
  let(:other_user) { create_confirmed_user }
  let(:room) { Room.create!(title: 'room', user: user) }
  let(:message) { room.messages.create!(body: 'original', user: user) }
  let(:headers) { json_headers('X-User-Id' => user.id.to_s) }
  let(:message_path) { "/api/rooms/#{room.id}/messages/#{message.id}" }

  # DBへ発行されたSELECT（データ取得命令）を記録します。構造確認用の命令は数えません。
  def table_selects(&request)
    queries = []
    subscriber = lambda do |_name, _start, _finish, _id, payload|
      sql = payload[:sql]
      queries << sql if sql.match?(/\ASELECT/i) && payload[:name] != 'SCHEMA'
    end
    # Count actual SQL, including attempts that the query cache would otherwise hide.
    # キャッシュで取得回数が隠れないようにし、指定されたリクエストの間だけSQL発行を監視します。
    ActiveRecord::Base.uncached do
      ActiveSupport::Notifications.subscribed(subscriber, 'sql.active_record', &request)
    end
    queries
  end

  # メッセージAPIに期待するJSON項目をまとめ、一覧・詳細・投稿・編集で同じ形式か比較します。
  def message_attributes(record)
    {
      'id' => record.id, 'body' => record.body, 'room_id' => room.id, 'user_id' => user.id,
      'created_at' => record.created_at.as_json, 'edited_at' => record.edited_at.as_json,
      'user' => { 'id' => user.id, 'name' => user.name }
    }
  end

  describe 'shared BFF authentication' do
    [nil, 'wrong-token', ''].each do |token|
      # 共有トークンなし・不一致・空文字を各APIへ送り、対象データを探す前に401で拒否することを確認します。
      it "rejects #{token.inspect} tokens on every protected controller before resource lookup" do
        invalid_headers = { 'X-BFF-Token' => token, 'Accept' => 'application/json' }.compact
        get '/api/rooms', headers: invalid_headers
        expect(response).to have_http_status(:unauthorized)
        expect(response.body).to be_empty

        get '/api/rooms/0/messages', headers: invalid_headers
        expect(response).to have_http_status(:unauthorized)

        patch '/api/users/0', params: { name: 'changed' }, headers: invalid_headers, as: :json
        expect(response).to have_http_status(:unauthorized)

        post '/api/auth/upsert', params: {}, headers: invalid_headers, as: :json
        expect(response).to have_http_status(:unauthorized)
      end
    end

    # サーバー側の共有トークンが空なら拒否します。ensure でテスト終了時に設定を元に戻します。
    it 'rejects requests when the configured token is empty' do
      previous_token = ENV.fetch('BFF_SHARED_TOKEN')
      ENV['BFF_SHARED_TOKEN'] = ''
      get '/api/rooms', headers: { 'X-BFF-Token' => previous_token }
      expect(response).to have_http_status(:unauthorized)
    ensure
      ENV['BFF_SHARED_TOKEN'] = previous_token
    end

    # メールとパスワードによるログインも、BFFの共有トークンが必要です。
    it 'requires the BFF token for credential login' do
      post '/api/auth/login', params: { email: user.email, password: 'Password1234' }, as: :json
      expect(response).to have_http_status(:unauthorized)
    end

    # 新規登録も共有トークンなしでは利用できないことを確認します。
    it 'requires the BFF token for registration' do
      post '/api/auth/signup', params: { name: 'new', email: 'new@example.com', password: 'Password1234' }, as: :json
      expect(response).to have_http_status(:unauthorized)
    end

    # 有効な共有トークン付きのプロフィール更新で、更新後の名前とユーザー情報が返ることを確認します。
    it 'allows profile updates with a valid BFF token' do
      patch "/api/users/#{user.id}", params: { name: 'changed' }, headers: headers, as: :json
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq('id' => user.id, 'email' => user.email, 'name' => 'changed', 'email_confirmation_required' => false)
    end

    # 外部ログインの初回連携は201、同じ連携の再利用は200となり、連携情報が重複しないことを確認します。
    it 'preserves OAuth creation and subsequent identity lookup responses' do
      allow(SecureRandom).to receive(:base58).with(16).and_return('StablePassword12')
      payload = { provider: 'google', providerSub: 'oauth-id', email: 'oauth@example.com', name: 'OAuth User', emailVerified: true }
      post '/api/auth/upsert', params: payload, headers: headers, as: :json
      expect(response).to have_http_status(:created)
      result = response.parsed_body
      expect(result).to eq('railsUserId' => User.find_by!(email: 'oauth@example.com').id, 'railsUserName' => 'OAuth User', 'railsUserEmail' => 'oauth@example.com')

      expect do
        post '/api/auth/upsert', params: payload, headers: headers, as: :json
      end.not_to change(Identity, :count)
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq(result)
    end
  end

  describe 'room responses and eager loading' do
    # ルーム一覧と詳細で、作者・表示用日時を含めた同じデータ形式を返すことを確認します。
    it 'keeps the list/detail fields, user and formatted creation time' do
      room
      get '/api/rooms', headers: headers
      expect(response).to have_http_status(:ok)
      list_item = response.parsed_body.find { |item| item['id'] == room.id }
      expect(list_item).to eq(
        'id' => room.id, 'title' => room.title, 'user_id' => user.id,
        'created_at' => room.created_at.as_json, 'created_at_text' => room.created_at_text,
        'user' => { 'id' => user.id, 'name' => user.name }
      )
      get "/api/rooms/#{room.id}", headers: headers
      expect(response.parsed_body).to eq(list_item)
    end

    # ルーム作成直後の応答は、一覧より少ない4項目だけを含む既存の仕様を確認します。
    it 'keeps creation responses smaller than list responses' do
      post '/api/rooms', params: { title: 'new', user_id: user.id }, headers: headers, as: :json
      expect(response).to have_http_status(:created)
      expect(response.parsed_body.keys).to contain_exactly('id', 'title', 'user_id', 'created_at')
    end

    # 複数ルームでも作者の取得を1回にまとめ、件数分の余分な問い合わせが増えるN+1問題を防ぎます。
    it 'loads authors in one SELECT for multiple rooms' do
      room
      Room.create!(title: 'other room', user: other_user)
      request_headers = headers
      queries = table_selects { get '/api/rooms', headers: request_headers }
      expect(response).to have_http_status(:ok)
      expect(queries.count { |sql| sql.include?('FROM "users"') }).to eq(1)
    end
  end

  describe 'message responses and eager loading' do
    # メッセージの一覧・詳細に、本文や日時と作者情報が同じ形で含まれることを確認します。
    it 'keeps list/detail fields and author data' do
      message
      get "/api/rooms/#{room.id}/messages", headers: headers
      expect(response).to have_http_status(:ok)
      expect(response.parsed_body).to eq([message_attributes(message)])
      get message_path, headers: headers
      expect(response.parsed_body).to eq(message_attributes(message))
    end

    # Railsへ直接投稿した場合、本文の前後の空白を残す既存の仕様を確認します。
    it 'preserves untrimmed message creation' do
      post "/api/rooms/#{room.id}/messages", params: { body: ' hello ', user_id: user.id }, headers: headers, as: :json
      expect(response).to have_http_status(:created)
      expect(response.parsed_body).to eq(message_attributes(room.messages.last))
      expect(response.parsed_body['body']).to eq(' hello ')
    end

    # 複数メッセージの作者も一括取得し、ユーザー取得が1回で済むことを確認します。
    it 'loads authors in one SELECT for multiple messages' do
      message
      room.messages.create!(body: 'other', user: other_user)
      path = "/api/rooms/#{room.id}/messages"
      request_headers = headers
      queries = table_selects { get path, headers: request_headers }
      expect(response).to have_http_status(:ok)
      expect(queries.count { |sql| sql.include?('FROM "users"') }).to eq(1)
    end
  end

  describe 'message editing' do
    # 編集時は前後の空白を除き、編集日時を保存し、既存のJSON形式で応答することを確認します。
    it 'trims the body, marks the edit time and preserves response fields' do
      freeze_time do
        patch message_path, params: { body: ' changed ' }, headers: headers, as: :json
        expect(response).to have_http_status(:ok)
        expect(message.reload.body).to eq('changed')
        expect(message.edited_at).to eq(Time.current)
        expect(response.parsed_body).to eq(message_attributes(message))
      end
    end

    # 時刻を固定して、投稿からちょうど1時間なら編集が許可されることを確認します。
    it 'allows the exact one-hour boundary' do
      freeze_time do
        message.update!(created_at: 1.hour.ago)
        patch message_path, params: { body: 'changed' }, headers: headers, as: :json
        expect(response).to have_http_status(:ok)
      end
    end

    # 投稿から1時間1秒たつと403で拒否され、元の本文が変わらないことを確認します。
    it 'rejects expired edits without changing the message' do
      freeze_time do
        message.update!(created_at: 1.hour.ago - 1.second)
        patch message_path, params: { body: 'changed' }, headers: headers, as: :json
        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body).to eq('error' => 'edit_window_expired')
        expect(message.reload.body).to eq('original')
      end
    end

    # 期限切れかつ本文が空白の場合、期限より先に本文不足の400が返る検証順を確認します。
    it 'checks empty text before the edit deadline' do
      message.update!(created_at: 2.hours.ago)
      patch message_path, params: { body: '   ' }, headers: headers, as: :json
      expect(response).to have_http_status(:bad_request)
      expect(response.parsed_body).to eq('error' => 'missing_body')
    end

    # 501文字の編集は422を返し、元の投稿を保持することを確認します。
    it 'preserves validation errors and the original message' do
      patch message_path, params: { body: 'x' * 501 }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body['errors']).not_to be_empty
      expect(message.reload.body).to eq('original')
    end
  end

  # 同じ確認を編集と削除の両方で行います。public_send は変数のHTTPメソッド名でリクエストを呼び出します。
  %i[patch delete].each do |verb|
    describe "#{verb} message authorization and lookup" do
      # 操作ユーザーが不明でも、先にルームが存在するか確認して404を返す順序を検証します。
      it 'checks room existence before requester identity' do
        public_send(verb, '/api/rooms/0/messages/0', params: { body: '' }, headers: json_headers, as: :json)
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body).to eq('error' => 'room_not_found')
      end

      # ルームが存在しても投稿がなければ、ユーザー確認より先に投稿なしの404を返します。
      it 'checks message existence before requester identity' do
        public_send(verb, "/api/rooms/#{room.id}/messages/0", params: { body: '' }, headers: json_headers, as: :json)
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body).to eq('error' => 'message_not_found')
      end

      # 対象の投稿が存在しても操作ユーザーが不明なら、401で拒否します。
      it 'rejects a missing requester' do
        public_send(verb, message_path, params: { body: '' }, headers: json_headers, as: :json)
        expect(response).to have_http_status(:unauthorized)
        expect(response.parsed_body).to eq('error' => 'unauthorized')
      end

      # 別ユーザーの操作は本文のチェックより先に403で拒否し、投稿内容を保持します。
      it 'checks ownership before body validation' do
        request_headers = json_headers('X-User-Id' => other_user.id.to_s)
        public_send(verb, message_path, params: { body: '' }, headers: request_headers, as: :json)
        expect(response).to have_http_status(:forbidden)
        expect(response.parsed_body).to eq('error' => 'forbidden')
        expect(message.reload.body).to eq('original')
      end

      # 実在する投稿IDでも、指定ルームに属していなければ404を返します。
      it 'does not fetch a message through another room' do
        another_room = Room.create!(title: 'another', user: user)
        path = "/api/rooms/#{another_room.id}/messages/#{message.id}"
        public_send(verb, path, params: { body: 'changed' }, headers: headers, as: :json)
        expect(response).to have_http_status(:not_found)
        expect(response.parsed_body).to eq('error' => 'message_not_found')
      end

      # 編集・削除時にルームと投稿を重複取得せず、それぞれSELECTが1回だけになることを確認します。
      it 'loads the room and message only once', :query_efficiency do
        path = message_path
        request_headers = headers
        queries = table_selects do
          public_send(verb, path, params: { body: 'changed' }, headers: request_headers, as: :json)
        end
        expect(response).to have_http_status(verb == :patch ? :ok : :no_content)
        expect(queries.count { |sql| sql.include?('FROM "rooms"') }).to eq(1)
        expect(queries.count { |sql| sql.include?('FROM "messages"') }).to eq(1)
      end
    end
  end

  # 編集期限を過ぎても本人の投稿は削除でき、件数が1つ減り本文なしの204が返ることを確認します。
  it 'deletes an owned message after the edit window, returning an empty 204' do
    message.update!(created_at: 2.hours.ago)
    path = message_path
    expect { delete path, headers: headers }.to change(Message, :count).by(-1)
    expect(response).to have_http_status(:no_content)
    expect(response.body).to be_empty
  end
end
