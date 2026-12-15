require 'rails_helper'

RSpec.describe 'Account changes', type: :request do
  include ActiveSupport::Testing::TimeHelpers

  let(:user) { create_confirmed_user }
  let(:other) { create_confirmed_user }
  let(:headers) { json_headers('X-User-Id' => user.id.to_s) }
  let(:password) { 'Password1234' }
  let(:replacement) { 'NextPass123' }
  let(:address) { 'new-address@example.test' }

  before { ActionMailer::Base.deliveries.clear }

  def request_address(current = password, target = address)
    patch "/api/users/#{user.id}", params: { name: 'Updated', email: target, current_password: current }, headers: headers, as: :json
  end

  def request_password(new_password = replacement, confirmation = new_password)
    patch '/api/user/password', params: { current_password: password, password: new_password, password_confirmation: confirmation }, headers: headers, as: :json
  end

  def verify(path, token, owner = user)
    post "/api/auth/email/#{path}", params: { token: token }, headers: json_headers('X-User-Id' => owner.id.to_s), as: :json
  end

  def deliver_link(purpose, recipient, fragment)
    action = EmailAction.find_by!(user: user, purpose: purpose)
    DeliverSecurityMailJob.perform_now(SecurityMailDelivery.last.id)
    mail = ActionMailer::Base.deliveries.last
    expect(mail.to).to eq([recipient])
    [mail.text_part, mail.html_part].each do |part|
      content = part.body.decoded
      expect(content).to include("purpose=#{fragment}", action.raw_token, '30分')
      expect(content).not_to include(password)
      expect(content).not_to include(replacement)
    end
    action.raw_token
  end

  it 'rejects missing, invalid and malformed passwords without changing the profile or sending mail' do
    [nil, '', 'wrong', [password]].each do |current|
      request_address(current)
      expect(response).to have_http_status(:unauthorized)
    end
    expect(user.reload.name).to eq('TestUser')
    expect(SecurityMailDelivery.count).to eq(0)
  end

  it 'rate limits password guesses across both settings' do
    10.times { request_address('wrong') }
    request_password
    expect(response).to have_http_status(:too_many_requests)
    expect(SecurityMailDelivery.count).to eq(0)
  end

  it 'sends to the old address first and requires two different one-time proofs for the same owner' do
    old = user.email
    request_address
    expect(SecurityMailDelivery.count).to eq(1)
    approval = deliver_link('email_change_approval', old, 'approve')
    expect(ActionMailer::Base.deliveries.last.text_part.body.decoded).to include(address)
    verify('change/confirm', approval)
    expect(response).to have_http_status(:unprocessable_entity)
    verify('change/approve', approval, other)
    expect(response).to have_http_status(:unprocessable_entity)
    verify('change/approve', approval)
    expect(response).to have_http_status(:accepted)
    expect(user.reload.email).to eq(old)
    verify('change/approve', approval)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(SecurityMailDelivery.count).to eq(2)
    final = deliver_link('email_change_verification', address, 'change')
    expect(final).not_to eq(approval)
    verify('change/confirm', final)
    expect(response).to have_http_status(:ok)
    expect(user.reload.email).to eq(address)
    verify('change/confirm', final)
    expect(response).to have_http_status(:unprocessable_entity)
  end

  it 'validates new passwords even for direct calls and never queues invalid input' do
    [nil, '', password, ['Bad12345'], "Ab1#{'x' * 70}"].each do |value|
      request_password(value)
      expect(response).to have_http_status(:unprocessable_entity)
    end
    request_password(replacement, nil)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(SecurityMailDelivery.count).to eq(0)
  end

  it 'keeps only a temporary hash and applies it after explicit approval by its owner' do
    request_password
    expect(response).to have_http_status(:accepted)
    action = EmailAction.find_by!(user: user, purpose: 'password_change')
    expect(action.attributes.values).not_to include(replacement, password)
    expect(Devise::Encryptor.compare(User, action.encrypted_password, replacement)).to be(true)
    token = deliver_link('password_change', user.email, 'password')
    verify('password/confirm', token, other)
    expect(response).to have_http_status(:unprocessable_entity)
    verify('password/confirm', token.reverse)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(user.reload.valid_password?(password)).to be(true)
    expect(user.valid_password?(replacement)).to be(false)
    verify('password/confirm', token)
    expect(response).to have_http_status(:ok)
    expect(user.reload.valid_password?(replacement)).to be(true)
    expect(user.valid_password?(password)).to be(false)
    expect(action.reload.encrypted_password).to be_nil
    verify('password/confirm', token)
    expect(response).to have_http_status(:unprocessable_entity)
  end

  it 'invalidates older requests and expires each link after 30 minutes' do
    request_password
    first = EmailAction.last.raw_token
    request_password
    expect(response).to have_http_status(:too_many_requests)
    travel 61.seconds
    request_password('Another123')
    second = EmailAction.last.raw_token
    verify('password/confirm', first)
    expect(response).to have_http_status(:unprocessable_entity)
    request_address
    approval = EmailAction.last.raw_token
    travel 30.minutes
    verify('password/confirm', second)
    expect(response).to have_http_status(:unprocessable_entity)
    verify('change/approve', approval)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(user.reload.valid_password?(password)).to be(true)
  end

  it 'invalidates a pending address change when the password changes' do
    request_address
    verify('change/approve', EmailAction.last.raw_token)
    pending = EmailAction.last.raw_token
    request_password
    verify('password/confirm', EmailAction.last.raw_token)
    expect(response).to have_http_status(:ok)
    verify('change/confirm', pending)
    expect(response).to have_http_status(:unprocessable_entity)
  end

  it 'cannot change a password using a link issued for an older address' do
    request_password
    pending = EmailAction.last
    token = pending.raw_token
    request_address
    verify('change/approve', EmailAction.last.raw_token)
    verify('change/confirm', EmailAction.last.raw_token)
    expect(response).to have_http_status(:ok)
    verify('password/confirm', token)
    expect(response).to have_http_status(:unprocessable_entity)
    expect(pending.reload.encrypted_password).to be_nil
  end
end
