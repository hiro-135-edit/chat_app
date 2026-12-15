# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Personal room data', type: :request do
  include ActiveSupport::Testing::TimeHelpers

  let(:owner) { create_confirmed_user }
  let(:visitor) { create_confirmed_user }
  let(:room) { Room.create!(title: 'room', user: owner) }
  def headers_for(user)
    json_headers('X-User-Id' => user.id.to_s)
  end

  %w[bookmarks bookmarks/ids history notifications notifications/unread_count].each do |path|
    it "requires the BFF token and current user for #{path}" do
      get "/api/#{path}", headers: headers_for(owner).except('X-BFF-Token')
      expect(response).to have_http_status(:unauthorized)
      get "/api/#{path}", headers: json_headers
      expect(response).to have_http_status(:unauthorized)
    end
  end
  ['', '0', '-1', '1oops', '999999999'].each do |identity|
    it "rejects malformed or nonexistent identities #{identity.inspect}" do
      get '/api/bookmarks', headers: json_headers('X-User-Id' => identity)
      expect(response).to have_http_status(:unauthorized)
    end
  end

  it 'stores bookmarks idempotently and ignores submitted identities' do
    2.times { put "/api/bookmarks/#{room.id}", params: { user_id: owner.id }, headers: headers_for(visitor), as: :json }
    expect(response).to have_http_status(:ok)
    expect(Bookmark.where(user: visitor, room: room).count).to eq(1)
    expect(owner.bookmarks.reload).to be_empty
    get '/api/bookmarks/ids', headers: headers_for(visitor)
    expect(response.parsed_body['room_ids']).to eq([room.id])
    get '/api/bookmarks', headers: headers_for(visitor)
    expect(response.parsed_body.first).to include('title' => 'room', 'user' => { 'id' => owner.id, 'name' => owner.name })
  end

  it 'scopes bookmark reads and removal to the authenticated user' do
    owner.bookmarks.create!(room: room)
    get '/api/bookmarks', params: { user_id: owner.id }, headers: headers_for(visitor)
    expect(response.parsed_body).to eq([])
    delete "/api/bookmarks/#{room.id}", headers: headers_for(visitor)
    expect(owner.bookmarks.count).to eq(1)
    delete "/api/bookmarks/#{room.id}", headers: headers_for(owner)
    expect(owner.bookmarks.reload).to be_empty
    expect(Room.exists?(room.id)).to be(true)
  end

  it 'rejects saving or visiting a nonexistent room' do
    %w[bookmarks history].each do |path|
      put "/api/#{path}/999999999", headers: headers_for(owner)
      expect(response).to have_http_status(:not_found)
    end
  end

  it 'enforces bookmark uniqueness at the database boundary' do
    owner.bookmarks.create!(room: room)
    expect do
      Bookmark.transaction(requires_new: true) { Bookmark.create!(user: owner, room: room) }
    end.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it 'updates the last visit without duplicates and orders by the latest visit' do
    other = Room.create!(title: 'other', user: owner)
    put "/api/history/#{room.id}", headers: headers_for(visitor)
    original = visitor.room_visits.find_by!(room: room).last_viewed_at
    travel_to(1.minute.from_now) { put "/api/history/#{other.id}", headers: headers_for(visitor) }
    travel_to(2.minutes.from_now) { put "/api/history/#{room.id}", headers: headers_for(visitor) }
    expect(visitor.room_visits.where(room: room).count).to eq(1)
    expect(visitor.room_visits.find_by!(room: room).last_viewed_at).to be > original
    get '/api/history', headers: headers_for(visitor)
    expect(response.parsed_body.map { |item| item['id'] }).to eq([room.id, other.id])
  end

  it 'deletes only the current user history, individually and in bulk' do
    owner.room_visits.create!(room: room, last_viewed_at: Time.current)
    visitor.room_visits.create!(room: room, last_viewed_at: Time.current)
    get '/api/history', headers: headers_for(visitor), params: { user_id: owner.id }
    expect(response.parsed_body.length).to eq(1)
    delete "/api/history/#{room.id}", headers: headers_for(visitor)
    expect(visitor.room_visits.reload).to be_empty
    visitor.room_visits.create!(room: room, last_viewed_at: Time.current)
    delete '/api/history', params: { user_id: owner.id }, headers: headers_for(visitor)
    expect(visitor.room_visits.reload).to be_empty
    expect(owner.room_visits.count).to eq(1)
    expect(Room.exists?(room.id)).to be(true)
  end

  it 'creates one notification only for another user new message' do
    expect { room.messages.create!(body: 'own', user: owner) }.not_to change(Notification, :count)
    message = nil
    expect { message = room.messages.create!(body: 'hello', user: visitor) }.to change(owner.notifications, :count).by(1)
    notification = owner.notifications.last
    expect(notification).to have_attributes(actor_id: visitor.id, room_id: room.id, message_id: message.id, read_at: nil)
    expect { message.update!(body: 'edited') }.not_to change(Notification, :count)
  end

  it 'rolls back a notification together with its message' do
    room
    visitor
    expect do
      Message.transaction(requires_new: true) do
        room.messages.create!(body: 'rolled back', user: visitor)
        raise ActiveRecord::Rollback
      end
    end.not_to change(Notification, :count)
    expect(room.messages.reload).to be_empty
  end

  it 'scopes notifications, unread counts and read updates to the recipient' do
    message = room.messages.create!(body: 'hello', user: visitor)
    notification = message.notifications.first
    get '/api/notifications', headers: headers_for(visitor), params: { user_id: owner.id }
    expect(response.parsed_body).to include('notifications' => [], 'unread_count' => 0)
    patch "/api/notifications/#{notification.id}", params: { read: true }, headers: headers_for(visitor), as: :json
    expect(response).to have_http_status(:not_found)
    expect(notification.reload.read_at).to be_nil
    get '/api/notifications/unread_count', headers: headers_for(owner)
    expect(response.parsed_body['unread_count']).to eq(1)
    patch "/api/notifications/#{notification.id}", params: { read: true }, headers: headers_for(owner), as: :json
    expect(response.parsed_body['unread_count']).to eq(0)
    expect(notification.reload.read_at).not_to be_nil
    patch "/api/notifications/#{notification.id}", params: { read: false }, headers: headers_for(owner), as: :json
    expect(response.parsed_body['unread_count']).to eq(1)
    expect(notification.reload.read_at).to be_nil
  end

  it 'validates read state and limits mark-all-read to the current recipient' do
    message = room.messages.create!(body: 'hello', user: visitor)
    other_room = Room.create!(title: 'visitor room', user: visitor)
    other_room.messages.create!(body: 'other', user: owner)
    patch "/api/notifications/#{message.notifications.first.id}", params: { read: 'true' }, headers: headers_for(owner), as: :json
    expect(response).to have_http_status(:bad_request)
    patch '/api/notifications/read_all', params: { user_id: visitor.id }, headers: headers_for(owner), as: :json
    expect(response.parsed_body['unread_count']).to eq(0)
    expect(owner.notifications.unread).to be_empty
    expect(visitor.notifications.unread.count).to eq(1)
  end

  it 'paginates notifications without N+1 queries' do
    32.times { |index| room.messages.create!(body: "message #{index}", user: visitor) }
    queries = []
    capture = ->(_name, _start, _finish, _id, payload) { queries << payload[:sql] if payload[:sql].start_with?('SELECT') && payload[:name] != 'SCHEMA' }
    ActiveSupport::Notifications.subscribed(capture, 'sql.active_record') do
      get '/api/notifications', headers: headers_for(owner)
    end
    expect(queries.length).to be <= 7
    first = response.parsed_body
    expect(first['notifications'].length).to eq(30)
    expect(first['unread_count']).to eq(32)
    expect(first['notifications'].first).to include('actor_name' => visitor.name, 'message_preview' => 'message 31')
    get '/api/notifications', params: { before: first['next_cursor'] }, headers: headers_for(owner)
    expect(response.parsed_body['notifications'].length).to eq(2)
    expect(response.parsed_body['next_cursor']).to be_nil
    get '/api/notifications', params: { before: 'invalid' }, headers: headers_for(owner)
    expect(response).to have_http_status(:bad_request)
  end

  it 'removes new associations when the linked message or room is deleted' do
    owner.bookmarks.create!(room: room)
    owner.room_visits.create!(room: room, last_viewed_at: Time.current)
    message = room.messages.create!(body: 'hello', user: visitor)
    message.destroy!
    expect(owner.notifications).to be_empty
    room.destroy!
    expect(owner.bookmarks.reload).to be_empty
    expect(owner.room_visits.reload).to be_empty
  end
end
