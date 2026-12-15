# frozen_string_literal: true

# 削除済みの古い機能へ、URL経由でアクセスできないことを確認するルーティングのテストです。
require 'rails_helper'

RSpec.describe 'Removed legacy controller isolation', type: :routing do
  # 登録済みのURL対応表から処理先を取り出し、廃止したコントローラー名が含まれないことを確認します。
  it 'has no route referring to the removed controllers' do
    controllers = Rails.application.routes.routes.map { |route| route.defaults[:controller] }.compact
    expect(controllers & %w[boards api/confirmations api/auth/social/google_logins]).to be_empty
  end

  ['/boards', '/api/boards', '/api/confirm', '/users/confirmation'].each do |path|
    # 配列の各URLについて、GETリクエストに対応する処理が登録されていないことを確認します。
    it "keeps the unsupported endpoint #{path} inaccessible" do
      expect(get: path).not_to be_routable
    end
  end
end
