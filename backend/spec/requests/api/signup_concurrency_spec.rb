require 'rails_helper'

# 別コネクションから同じトークンを使い、実DBのロックによる一度限りの消費を確認します。
RSpec.describe 'Signup confirmation concurrency', type: :request do
  self.use_transactional_tests = false

  it 'allows only one concurrent confirmation to obtain a login identity' do
    email = "signup-race-#{SecureRandom.hex(12)}@example.test"
    threads = []
    begin
      EmailRegistration.new(name: 'Concurrent', email: email, password: 'Password1234').request
      action = EmailAction.find_by!(email: email, purpose: 'signup')
      token = action.raw_token
      ready = Queue.new
      start = Queue.new
      threads = 2.times.map do
        Thread.new do
          ActiveRecord::Base.connection_pool.with_connection do
            ready << true
            start.pop
            begin
              [:ok, EmailRegistration.confirm(token).id]
            rescue EmailRegistration::InvalidToken
              [:invalid, nil]
            end
          end
        end
      end
      2.times { ready.pop }
      2.times { start << true }
      results = threads.map do |thread|
        raise 'Confirmation did not finish' unless thread.join(10)

        thread.value
      end
      expect(results.map(&:first).sort).to eq(%i[invalid ok])
      expect(User.where(email: email).count).to eq(1)
      expect(User.find_by!(email: email).email_verified_at).not_to be_nil
      expect(action.reload.used_at).not_to be_nil
      expect(action.encrypted_password).to be_nil
    ensure
      threads.each { |thread| thread.kill.join if thread.alive? }
      # この例で作ったレコードだけを除去し、既存データや別テストのデータは触りません。
      EmailAction.where(email: email).destroy_all
      User.where(email: email).destroy_all
    end
  end
end
