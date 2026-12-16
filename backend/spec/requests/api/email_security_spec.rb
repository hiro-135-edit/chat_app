require 'rails_helper'

# 実際のモデル・API・Mailerを使い、メール以外の外部通信は発生させません。
RSpec.describe 'Email security', type: :request do
  include ActiveSupport::Testing::TimeHelpers

  let(:password) { 'Password1234' }
  let(:signup) { { name: 'Mail User', email: 'mail-user@example.test', password: password } }
  let(:user) { create_confirmed_user }
  let(:other) { create_confirmed_user }
  let(:headers) { json_headers('X-User-Id' => user.id.to_s) }

  before { ActionMailer::Base.deliveries.clear }

  def register
    post '/api/auth/signup', params: signup, headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    EmailAction.find_by!(purpose: 'signup', email: signup[:email])
  end

  def deletion_token
    post '/api/auth/email/deletion/request', headers: headers, as: :json
    expect(response).to have_http_status(:accepted)
    EmailAction.find_by!(purpose: 'delete_account', user: user).raw_token
  end

  def confirm(token)
    post '/api/auth/email/confirm', params: { token: token }, headers: json_headers, as: :json
  end

  it 'stores only a temporary registration and hashes the password and token' do
    expect { register }.not_to change(User, :count)
    action = EmailAction.last
    expect(action.encrypted_password).not_to eq(password)
    expect(Devise::Encryptor.compare(User, action.encrypted_password, password)).to be(true)
    expect(action.token_digest).to eq(Digest::SHA256.hexdigest(action.raw_token))
    expect(action.attributes.values).not_to include(action.raw_token, password)
    expect(action.expires_at).to be_within(2.seconds).of(10.minutes.from_now)
    expect(SecurityMailDelivery.count).to eq(1)
    expect(ActionMailer::Base.deliveries).to be_empty
    post '/api/auth/login', params: signup.slice(:email, :password), headers: json_headers, as: :json
    expect(response).to have_http_status(:unauthorized)
  end

  it 'creates the account only after successful verification and consumes the token' do
    action = register
    token = action.raw_token
    expect { confirm(token) }.to change(User, :count).by(1)
    expect(response).to have_http_status(:ok)
    created = User.find_by!(email: signup[:email])
    expect(response.parsed_body).to eq('message' => 'registration_complete', 'id' => created.id, 'email' => created.email, 'name' => created.name)
    expect(response.headers['Cache-Control']).to include('no-store')
    expect(created.valid_password?(password)).to be(true)
    expect(created.email_verified_at).not_to be_nil
    expect(action.reload.used_at).not_to be_nil
    expect(action.encrypted_password).to be_nil
    expect { confirm(token) }.not_to change(User, :count)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq('error' => 'invalid_or_expired_token')
    post '/api/auth/login', params: signup.slice(:email, :password), headers: json_headers, as: :json
    expect(response).to have_http_status(:ok)
  end

  it 'accepts the initial signup link one second before its ten-minute expiry' do
    freeze_time do
      action = register
      token = action.raw_token
      travel 10.minutes - 1.second
      expect { confirm(token) }.to change(User, :count).by(1)
      expect(response).to have_http_status(:ok)
    end
  end

  it 'rejects malformed, tampered and expired tokens without creating users' do
    action = register
    [nil, '', 'invalid', "#{action.id}.#{'f' * 64}"].each do |token|
      expect { confirm(token) }.not_to change(User, :count)
      expect(response).to have_http_status(:unprocessable_content)
    end
    token = action.raw_token
    travel_to(11.minutes.from_now) { confirm(token) }
    expect(response).to have_http_status(:unprocessable_content)
  end

  it 'rotates tokens on resend, including after 10 minutes, and skips old queued messages' do
    action = register
    old = action.raw_token
    travel_to(11.minutes.from_now) do
      post '/api/auth/email/resend', params: { email: signup[:email] }, headers: json_headers, as: :json
      expect(response).to have_http_status(:accepted)
      expect(action.reload.raw_token).not_to eq(old)
      expect(action.expires_at).to be_within(1.second).of(5.minutes.from_now)
      confirm(old)
      expect(response).to have_http_status(:unprocessable_content)
      SecurityMailDelivery.order(:id).each { |delivery| DeliverSecurityMailJob.perform_now(delivery.id) }
      expect(ActionMailer::Base.deliveries.length).to eq(1)
      [ActionMailer::Base.deliveries.last.text_part, ActionMailer::Base.deliveries.last.html_part].each do |part|
        expect(part.body.decoded).to include('5分')
      end
      expect(SecurityMailDelivery.order(:id).pluck(:status)).to eq(%w[skipped sent])
      confirm(action.raw_token)
      expect(response).to have_http_status(:ok)
    end
  end

  it 'never returns a login identity for a token with a different purpose' do
    token = deletion_token
    expect { confirm(token) }.not_to change(User, :count)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq('error' => 'invalid_or_expired_token')
    expect(EmailAction.resolve(token, purpose: 'delete_account')).not_to be_nil
  end

  it 'rejects a valid confirmation token without the BFF secret and does not consume it' do
    action = register
    token = action.raw_token
    expect { post '/api/auth/email/confirm', params: { token: token }, as: :json }.not_to change(User, :count)
    expect(response).to have_http_status(:unauthorized)
    expect(action.reload.used_at).to be_nil
  end

  it 'does not return a session identity or consume the proof if user creation fails' do
    action = register
    token = action.raw_token
    allow_any_instance_of(User).to receive(:save!).and_raise(ActiveRecord::RecordInvalid)
    expect { confirm(token) }.not_to change(User, :count)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq('error' => 'invalid_or_expired_token')
    expect(action.reload.used_at).to be_nil
  end

  it 'rechecks a token consumed after resolution and before acquiring its lock' do
    action = register
    token = action.raw_token
    allow(EmailAction).to receive(:resolve).and_wrap_original do |original, *args, **kwargs|
      resolved = original.call(*args, **kwargs)
      # 別リクエストが先に消費した状態をDBへ反映し、取得済みの古い値を返します。
      EmailAction.find(action.id).consume!
      resolved
    end
    expect { confirm(token) }.not_to change(User, :count)
    expect(response).to have_http_status(:unprocessable_content)
    expect(response.parsed_body).to eq('error' => 'invalid_or_expired_token')
  end

  it 'rejects tokens at the exact expiry boundary, including resends' do
    action = register
    token = action.raw_token
    travel_to(action.expires_at, with_usec: true) do
      expect { confirm(token) }.not_to change(User, :count)
      expect(response).to have_http_status(:unprocessable_content)
      post '/api/auth/email/resend', params: { email: signup[:email] }, headers: json_headers, as: :json
      expect(response).to have_http_status(:accepted)
    end
    token = action.reload.raw_token
    travel_to(action.expires_at, with_usec: true) do
      expect { confirm(token) }.not_to change(User, :count)
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq('error' => 'invalid_or_expired_token')
    end
  end

  it 'gives generic responses for existing and missing email addresses' do
    user
    post '/api/auth/signup', params: signup.merge(email: user.email.upcase), headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    generic = response.parsed_body
    expect(EmailAction.count).to eq(0)
    post '/api/auth/email/resend', params: { email: 'unknown@example.test' }, headers: json_headers, as: :json
    expect(response.parsed_body).to eq(generic)
    expect(SecurityMailDelivery.count).to eq(0)
  end

  it 'prevents immediate repeated sends without revealing account existence' do
    register
    post '/api/auth/email/resend', params: { email: signup[:email] }, headers: json_headers, as: :json
    expect(response).to have_http_status(:too_many_requests)
    expect(SecurityMailDelivery.count).to eq(1)
  end

  it 'does not use the resend cooldown when correcting invalid signup input' do
    post '/api/auth/signup', params: signup.merge(password: 'invalid'), headers: json_headers, as: :json
    expect(response).to have_http_status(:unprocessable_content)
    expect { register }.to change(SecurityMailDelivery, :count).by(1)
  end

  it 'checks the full minute between sends across a wall-clock minute boundary' do
    start = Time.current.beginning_of_minute + 59.seconds
    travel_to(start) { register }
    travel_to(start + 2.seconds) do
      post '/api/auth/email/resend', params: { email: signup[:email] }, headers: json_headers, as: :json
      expect(response).to have_http_status(:too_many_requests)
    end
    travel_to(start + 61.seconds) do
      post '/api/auth/email/resend', params: { email: signup[:email] }, headers: json_headers, as: :json
      expect(response).to have_http_status(:accepted)
    end
    expect(SecurityMailDelivery.count).to eq(2)
  end

  it 'permits deletion after email change but rate limits repeated deletion requests' do
    patch "/api/users/#{user.id}", params: { email: 'fresh@example.test', current_password: password }, headers: headers, as: :json
    approval = EmailAction.find_by!(purpose: 'email_change_approval', user: user).raw_token
    post '/api/auth/email/change/approve', params: { token: approval }, headers: headers, as: :json
    expect(response).to have_http_status(:accepted)
    token = EmailAction.find_by!(purpose: 'email_change_verification').raw_token
    post '/api/auth/email/change/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    deletion_token
    expect(EmailAction.find_by!(purpose: 'delete_account').email).to eq('fresh@example.test')
    post '/api/auth/email/deletion/request', headers: headers, as: :json
    expect(response).to have_http_status(:too_many_requests)
  end

  it 'rejects invalid mailbox syntax and non-string input before enqueueing' do
    [{ email: 'first,second@example.test' }, { email: "#{'a' * 250}@example.test" }, { password: ['Password1234'] }, { name: { invalid: 'object' } }].each do |invalid|
      post '/api/auth/signup', params: signup.merge(invalid), headers: json_headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
    end
    expect(SecurityMailDelivery.count).to eq(0)
  end

  it 'disables Devise endpoints that bypass email verification or final confirmation' do
    post '/users', params: { user: signup }, as: :json
    expect(response).to have_http_status(:not_found)
    delete '/users', headers: headers, as: :json
    expect(response).to have_http_status(:not_found)
    expect(User.exists?(user.id)).to be(true)
  end

  it 'limits verification attempts even for unknown tokens' do
    11.times { confirm('invalid') }
    expect(response).to have_http_status(:too_many_requests)
  end

  it 'removes inactive temporary data after 24 hours without deleting users' do
    user
    action = register
    travel_to(25.hours.from_now) do
      expect { SecurityMailMaintenance.run }.not_to change(User, :count)
      expect(EmailAction.exists?(action.id)).to be(false)
      expect(SecurityMailDelivery.count).to eq(0)
      expect(SecurityRateLimit.count).to be_positive
    end
    travel_to(3.days.from_now) do
      SecurityMailMaintenance.run
      expect(SecurityRateLimit.count).to eq(0)
    end
  end

  it 'has database uniqueness for normalized emails and temporary scopes' do
    user
    expect do
      User.transaction(requires_new: true) { User.insert!({ name: 'collision', email: user.email.upcase, encrypted_password: user.encrypted_password, created_at: Time.current, updated_at: Time.current }) }
    end.to raise_error(ActiveRecord::RecordNotUnique)
    action = register
    expect do
      EmailAction.transaction(requires_new: true) { EmailAction.create!(purpose: 'signup', scope_key: action.scope_key, expires_at: 10.minutes.from_now) }
    end.to raise_error(ActiveRecord::RecordNotUnique)
  end

  it 'requires shared-token authentication on signup, login, and all mail endpoints' do
    %w[signup login email/resend email/confirm email/deletion/request email/deletion/inspect email/deletion/confirm email/change/approve email/change/confirm email/password/confirm email/oauth login_notifications].each do |path|
      post "/api/auth/#{path}", params: signup, as: :json
      expect(response).to have_http_status(:unauthorized)
    end
  end

  it 'does not delete on request, inspection, GET, or the legacy password endpoint' do
    token = deletion_token
    expect(User.exists?(user.id)).to be(true)
    post '/api/auth/email/deletion/inspect', params: { token: token }, headers: headers, as: :json
    expect(response.parsed_body['email']).to eq(user.email)
    get '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers
    expect(response).to have_http_status(:not_found)
    delete '/api/user', params: { current_password: password }, headers: headers, as: :json
    expect(response).to have_http_status(:conflict)
    expect(User.exists?(user.id)).to be(true)
  end

  it 'requires the token owner and a 15-minute valid deletion token' do
    token = deletion_token
    post '/api/auth/email/deletion/confirm', params: { token: token, user_id: user.id }, headers: json_headers('X-User-Id' => other.id.to_s), as: :json
    expect(response).to have_http_status(:unprocessable_content)
    travel_to(16.minutes.from_now) { post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json }
    expect(response).to have_http_status(:unprocessable_content)
    expect(User.exists?(user.id)).to be(true)
  end

  it 'deletes dependent content atomically and makes every old session unusable' do
    own_room = user.rooms.create!(title: 'own')
    other_room = other.rooms.create!(title: 'other')
    own_room.messages.create!(user: other, body: 'reply')
    own_message = other_room.messages.create!(user: user, body: 'mine')
    user.bookmarks.create!(room: other_room)
    user.room_visits.create!(room: other_room, last_viewed_at: Time.current)
    user.identities.create!(provider: 'google', uid: 'delete-me')
    token = deletion_token
    post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(User.exists?(user.id)).to be(false)
    expect(Room.exists?(own_room.id)).to be(false)
    expect(Message.exists?(own_message.id)).to be(false)
    expect(Bookmark.where(user_id: user.id)).to be_empty
    expect(RoomVisit.where(user_id: user.id)).to be_empty
    expect(Identity.where(user_id: user.id)).to be_empty
    expect(Notification.where(actor_id: user.id).or(Notification.where(recipient_id: user.id))).to be_empty
    expect(other.reload.rooms).to include(other_room)
    get '/api/auth/session_status', headers: headers
    expect(response).to have_http_status(:unauthorized)
    post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:unauthorized)
  end

  it 'does not consume the deletion token if account destruction fails' do
    token = deletion_token
    allow_any_instance_of(User).to receive(:destroy!).and_raise(ActiveRecord::RecordNotDestroyed)
    expect do
      post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json
    end.to raise_error(ActiveRecord::RecordNotDestroyed)
    expect(User.exists?(user.id)).to be(true)
    expect(EmailAction.resolve(token, purpose: 'delete_account')).not_to be_nil
  end

  it 'binds deletion confirmation to the email address at request time' do
    token = deletion_token
    user.update!(email: 'changed@example.test')
    post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:unprocessable_content)
  end

  it 'rejects the wrong purpose and unauthenticated deletion requests' do
    token = register.raw_token
    post '/api/auth/email/deletion/request', headers: json_headers
    expect(response).to have_http_status(:unauthorized)
    post '/api/auth/email/deletion/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:unprocessable_content)
  end

  it 'keeps legacy accounts usable and verifies profile email changes before applying them' do
    original = user.email
    expect(user.email_verified_at).to be_nil
    post '/api/auth/login', params: { email: original, password: password }, headers: json_headers, as: :json
    expect(response).to have_http_status(:ok)
    patch "/api/users/#{user.id}", params: { name: 'Updated', email: 'new@example.test', current_password: password }, headers: headers, as: :json
    expect(response.parsed_body['email_confirmation_required']).to be(true)
    expect(user.reload.email).to eq(original)
    approval = EmailAction.find_by!(purpose: 'email_change_approval', user: user).raw_token
    post '/api/auth/email/change/approve', params: { token: approval }, headers: headers, as: :json
    expect(response).to have_http_status(:accepted)
    expect(user.reload.email).not_to eq('new@example.test')
    token = EmailAction.find_by!(purpose: 'email_change_verification', user: user).raw_token
    post '/api/auth/email/change/confirm', params: { token: token }, headers: json_headers('X-User-Id' => other.id.to_s), as: :json
    expect(response).to have_http_status(:unprocessable_content)
    post '/api/auth/email/change/confirm', params: { token: token }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(user.reload.email).to eq('new@example.test')
    expect(user.email_verified_at).not_to be_nil
  end

  it 'queues one notification per successful login event and ignores duplicates' do
    event = { event_id: SecureRandom.uuid, login_method: 'google', browser: 'Chrome', operating_system: 'macOS', device: 'PC', ip_address: '127.0.0.1' }
    2.times { post '/api/auth/login_notifications', params: event, headers: headers, as: :json }
    expect(response).to have_http_status(:accepted)
    expect(LoginEvent.count).to eq(1)
    expect(SecurityMailDelivery.count).to eq(1)
    delivery = SecurityMailDelivery.last
    2.times { DeliverSecurityMailJob.perform_now(delivery.id) }
    expect(ActionMailer::Base.deliveries.length).to eq(1)
    mail = ActionMailer::Base.deliveries.last
    expect(mail.to).to eq([user.email])
    expect(mail.text_part.body.decoded).to include('日本時間', '127.0.0.1', 'Chrome', 'macOS', 'Google', '心当たり')
    expect(mail.html_part.body.decoded).to include('ツナガル', '#06b6d4')
  end

  it 'records mail failure without retrying the same login event or blocking login' do
    event = { event_id: SecureRandom.uuid, login_method: 'credentials' }
    post '/api/auth/login_notifications', params: event, headers: headers, as: :json
    allow(SecurityMailer).to receive(:login_notification).and_raise(Net::SMTPFatalError.new('failure'))
    delivery = SecurityMailDelivery.last
    expect { DeliverSecurityMailJob.perform_now(delivery.id) }.not_to raise_error
    expect(delivery.reload.status).to eq('failed')
    DeliverSecurityMailJob.perform_now(delivery.id)
    expect(SecurityMailer).to have_received(:login_notification).once
    post '/api/auth/login', params: { email: user.email, password: password }, headers: json_headers, as: :json
    expect(response).to have_http_status(:ok)
  end

  it 'skips undeliverable legacy OAuth addresses and validates event metadata' do
    user.update!(email: 'oauth-twitter-id@example.invalid')
    post '/api/auth/login_notifications', params: { event_id: 'bad', login_method: 'invented' }, headers: headers, as: :json
    expect(response).to have_http_status(:bad_request)
    post '/api/auth/login_notifications', params: { event_id: SecureRandom.uuid, login_method: 'twitter', ip_address: 'forged' }, headers: headers, as: :json
    expect(LoginEvent.last.ip_address).to be_nil
    DeliverSecurityMailJob.perform_now(SecurityMailDelivery.last.id)
    expect(SecurityMailDelivery.last.status).to eq('skipped')
    post '/api/auth/email/deletion/request', headers: headers
    expect(response).to have_http_status(:unprocessable_content)
  end

  it 'renders escaped HTML plus text for signup and deletion without logging token contents' do
    action = register
    action.update!(name: '<script>alert(1)</script>')
    mail = SecurityMailer.signup(action)
    expect(mail.html_part.body.decoded).to include('&lt;script&gt;', '#purpose=signup', '10分')
    expect(mail.html_part.body.decoded).not_to include('<script>')
    expect(mail.text_part.body.decoded).to include(action.raw_token)
    token = deletion_token
    deletion = EmailAction.resolve(token, purpose: 'delete_account')
    expect(SecurityMailer.deletion(deletion).text_part.body.decoded).to include('15分', '最終確認')
    expect(SecurityMailer.logger).to be_nil
  end

  it 'allows verified Google email without extra mail and never trusts an unverified email for linking' do
    post '/api/auth/upsert', params: { provider: 'google', providerSub: 'verified', email: user.email, name: 'Provider name', emailVerified: true }, headers: json_headers, as: :json
    expect(response.parsed_body['railsUserId']).to eq(user.id)
    expect(SecurityMailDelivery.count).to eq(0)
    post '/api/auth/upsert', params: { provider: 'google', providerSub: 'unverified', email: user.email, emailVerified: false }, headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    expect(response.parsed_body['verification_required']).to be(true)
    expect(Identity.where(uid: 'unverified')).to be_empty
  end

  it 'verifies an email for a new OAuth identity and preserves existing OAuth logins' do
    post '/api/auth/upsert', params: { provider: 'twitter', providerSub: 'new-x', name: 'X user' }, headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    setup = response.parsed_body['setup_token']
    expect { post '/api/auth/email/oauth', params: { token: setup, email: 'x-user@example.test' }, headers: json_headers, as: :json }.not_to change(User, :count)
    expect(response).to have_http_status(:accepted)
    action = EmailAction.find_by!(purpose: 'signup', email: 'x-user@example.test')
    expect(action.expires_at).to be_within(1.second).of(10.minutes.from_now)
    confirm(action.raw_token)
    expect(response).to have_http_status(:ok)
    created = User.find_by!(email: action.email)
    expect(created.identities.first.uid).to eq('new-x')
    post '/api/auth/upsert', params: { provider: 'twitter', providerSub: 'new-x' }, headers: json_headers, as: :json
    expect(response.parsed_body['railsUserId']).to eq(created.id)
  end
end
