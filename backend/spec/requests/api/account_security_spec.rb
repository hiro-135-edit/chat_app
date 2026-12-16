require 'rails_helper'

# 既存の入力検証・プロフィール・パスワード操作がメール認証導入後も保たれることを確認します。
RSpec.describe 'Account validation and persistence', type: :request do
  let(:password) { 'Password1234' }
  let(:user) { create_confirmed_user(password: password) }
  let(:other_user) { create_confirmed_user }
  let(:headers) { json_headers('X-User-Id' => user.id.to_s) }
  let(:signup) { { name: 'Alice', email: 'alice@example.com', password: password } }

  [nil, '', '   '].each do |blank|
    %i[email name password].each do |field|
      it "rejects blank #{field}=#{blank.inspect} before registration" do
        expect { post '/api/auth/signup', params: signup.merge(field => blank), headers: json_headers, as: :json }.not_to change(User, :count)
        expect(response).to have_http_status(:unprocessable_content)
        expect(response.parsed_body).to eq('error' => "missing_#{field}")
      end
    end
  end
  [['invalid', 'Password1234', 'email_invalid'], ['a@example.com', 'Aa1', 'password_too_short'], ['a@example.com', 'Abc1234', 'password_complexity_invalid'], ['a@example.com', 'abcdefgh', 'password_complexity_invalid'], ['a@example.com', '12345678', 'password_complexity_invalid']].each do |email, supplied, code|
    it "rejects invalid input #{code} without creating an account" do
      post '/api/auth/signup', params: signup.merge(email: email, password: supplied), headers: json_headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body['error_codes']).to include(code)
      expect(EmailAction.count).to eq(0)
    end
  end
  it 'accepts nested email input and ignores submitted IDs or hashes' do
    nested = { email: "  #{signup[:email].upcase}  ", name: 'Injected', password: 'Attack123', id: 999, encrypted_password: 'injected' }
    post '/api/auth/signup', params: signup.except(:email).merge(registration: nested, id: 999, encrypted_password: 'injected'), headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    expect(User.count).to eq(0)
    expect(EmailAction.last.email).to eq(signup[:email])
    expect(EmailAction.last.name).to eq(signup[:name])
    expect(EmailAction.last.id).not_to eq(999)
    expect(Devise::Encryptor.compare(User, EmailAction.last.encrypted_password, password)).to be(true)
  end
  it 'prioritizes the top-level registration email over nested input' do
    post '/api/auth/signup', params: signup.merge(registration: { email: 'other@example.test' }), headers: json_headers, as: :json
    expect(response).to have_http_status(:accepted)
    expect(EmailAction.last.email).to eq(signup[:email])
  end
  it 'does not bypass invalid top-level email input using a valid nested address' do
    [nil, false, '', [], {}].each do |invalid|
      post '/api/auth/signup', params: signup.merge(email: invalid, registration: { email: signup[:email] }), headers: json_headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq('error' => 'missing_email')
    end
    expect(EmailAction.count).to eq(0)
    expect(SecurityMailDelivery.count).to eq(0)
    expect(User.count).to eq(0)
  end
  it 'rejects malformed nested registration input without an exception or mail' do
    [[], 'invalid', 1].each do |nested|
      post '/api/auth/signup', params: signup.except(:email).merge(registration: nested), headers: json_headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(response.parsed_body).to eq('error' => 'missing_email')
    end
    expect(SecurityMailDelivery.count).to eq(0)
  end
  [[nil, nil], ['', 'Password1234'], ['a@example.com', ''], [' ', ' ']].each do |email, supplied|
    it "rejects missing credentials #{[email, supplied].inspect}" do
      post '/api/auth/login', params: { email: email, password: supplied }, headers: json_headers, as: :json
      expect(response).to have_http_status(:bad_request)
    end
  end
  it 'does not reveal whether invalid credentials refer to an existing user' do
    post '/api/auth/login', params: { email: 'missing@example.com', password: password }, headers: json_headers, as: :json
    missing = response.parsed_body
    post '/api/auth/login', params: { email: user.email, password: 'wrong' }, headers: json_headers, as: :json
    expect(response).to have_http_status(:unauthorized)
    expect(response.parsed_body).to eq(missing)
  end
  it 'keeps nested login credentials compatible' do
    post '/api/auth/login', params: { session: { email: user.email.upcase, password: password } }, headers: json_headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body['id']).to eq(user.id)
  end
  it 'rejects profile changes to another user even with valid BFF authentication' do
    patch "/api/users/#{other_user.id}", params: { name: 'changed' }, headers: headers, as: :json
    expect(response).to have_http_status(:forbidden)
    expect(other_user.reload.name).to eq('TestUser')
  end
  ['', 'invalid'].each do |email|
    it "rejects invalid profile email #{email.inspect} without changing the existing address" do
      old = user.email
      patch "/api/users/#{user.id}", params: { name: 'changed', email: email }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
      expect(user.reload.email).to eq(old)
    end
  end
  it 'does not reveal duplicate profile email or overwrite another account' do
    original = user.email
    patch "/api/users/#{user.id}", params: { email: other_user.email, current_password: password }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(response.parsed_body['email_confirmation_required']).to be(true)
    expect(user.reload.email).to eq(original)
    expect(EmailAction.count).to eq(0)
  end
  it 'filters passwords and identity fields from profile changes' do
    patch "/api/users/#{user.id}", params: { name: 'Changed', password: 'Attack123', user_id: other_user.id }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(user.reload.valid_password?(password)).to be(true)
    expect(other_user.reload.name).to eq('TestUser')
  end
  [nil, '', 'wrong'].each do |current|
    it "rejects invalid current password #{current.inspect}" do
      patch '/api/user/password', params: { current_password: current, password: 'Next1234', password_confirmation: 'Next1234' }, headers: headers, as: :json
      expect(response).to have_http_status(:unauthorized)
      expect(user.reload.valid_password?(password)).to be(true)
    end
  end
  [%w[Next1234 Mismatch1], %w[Abc1234 Abc1234], %w[lettersOnly lettersOnly]].each do |replacement, confirmation|
    it "rejects invalid replacement #{replacement}" do
      patch '/api/user/password', params: { current_password: password, password: replacement, password_confirmation: confirmation }, headers: headers, as: :json
      expect(response).to have_http_status(:unprocessable_content)
    end
  end
  it 'takes password-change identity only from the authenticated header' do
    other_user
    patch '/api/user/password', params: { user_id: other_user.id, current_password: password, password: 'Next1234', password_confirmation: 'Next1234' }, headers: headers, as: :json
    expect(response).to have_http_status(:accepted)
    expect(user.reload.valid_password?(password)).to be(true)
    action = EmailAction.find_by!(purpose: 'password_change')
    expect(action.user_id).to eq(user.id)
    post '/api/auth/email/password/confirm', params: { token: action.raw_token }, headers: headers, as: :json
    expect(response).to have_http_status(:ok)
    expect(user.reload.valid_password?('Next1234')).to be(true)
    expect(other_user.reload.valid_password?(password)).to be(true)
  end
  it 'requires shared authentication for profile editing' do
    patch "/api/users/#{user.id}", params: { name: 'attack' }, headers: { 'X-User-Id' => user.id.to_s }, as: :json
    expect(response).to have_http_status(:unauthorized)
  end
end
