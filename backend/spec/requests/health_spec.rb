# frozen_string_literal: true

# 稼働準備を確認する /health/ready が、DBの利用可否に応じて正しい応答を返すか検証します。
require 'rails_helper'

RSpec.describe 'Infrastructure readiness', type: :request do
  # DB確認用の SELECT 1 が呼ばれて成功する状況を再現し、200と ready を返すことを確認します。
  it 'checks the Rails database connection' do
    expect(ActiveRecord::Base.connection).to receive(:select_value).with('SELECT 1').and_return(1)
    get '/health/ready'
    expect(response).to have_http_status(:ok)
    expect(response.body).to eq('ready')
  end

  # DB接続エラーを意図的に発生させ、接続の詳細を漏らさず503と unavailable を返すことを確認します。
  it 'fails readiness when the database is unavailable without exposing details' do
    allow(ActiveRecord::Base.connection).to receive(:select_value)
      .with('SELECT 1').and_raise(ActiveRecord::ConnectionNotEstablished, 'private connection details')
    get '/health/ready'
    expect(response).to have_http_status(:service_unavailable)
    expect(response.body).to eq('unavailable')
  end
end
