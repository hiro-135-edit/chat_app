# frozen_string_literal: true

require 'rails_helper'

RSpec.describe 'Infrastructure readiness', type: :request do
  it 'checks the Rails database connection' do
    expect(ActiveRecord::Base.connection).to receive(:select_value).with('SELECT 1').and_return(1)
    get '/health/ready'
    expect(response).to have_http_status(:ok)
    expect(response.body).to eq('ready')
  end

  it 'fails readiness when the database is unavailable without exposing details' do
    allow(ActiveRecord::Base.connection).to receive(:select_value)
      .with('SELECT 1').and_raise(ActiveRecord::ConnectionNotEstablished, 'private connection details')
    get '/health/ready'
    expect(response).to have_http_status(:service_unavailable)
    expect(response.body).to eq('unavailable')
  end
end
