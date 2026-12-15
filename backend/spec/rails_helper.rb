# spec/rails_helper.rb
# Railsのテストを実行する共通設定です。アプリを読む前に、実行されたコードの範囲の計測を開始します。
require 'simplecov'
require 'simplecov-lcov'

# 計測結果の保存先を環境変数で指定でき、未指定なら coverage に保存します。
coverage_directory = ENV.fetch('COVERAGE_DIR', 'coverage')
SimpleCov.coverage_dir coverage_directory

# エディターなどで読めるLCOV形式で、結果を1つのファイルにまとめます。
SimpleCov::Formatter::LcovFormatter.config do |c|
  c.output_directory = coverage_directory
  c.lcov_file_name = 'lcov.info'
  c.report_with_single_file = true
end

SimpleCov.formatter = SimpleCov::Formatter::LcovFormatter
# 条件分岐の通過も計測し、行の実行率が80%を下回る場合はチェックを失敗にします。
SimpleCov.start 'rails' do
  enable_coverage :branch
  minimum_coverage line: 80
end

# 未設定ならテスト環境とテスト用の共有トークンを指定します。既にある環境変数は上書きしません。
ENV['RAILS_ENV'] ||= 'test'
ENV['BFF_SHARED_TOKEN'] ||= 'test-bff-token'
ENV['EMAIL_TOKEN_SECRET'] ||= 'isolated-email-test-secret-000000000000000000'
ENV['MAIL_DELIVERY'] = 'test'

# Rails本体を起動し、本番環境と判定された場合は誤実行を防ぐため中断します。
require File.expand_path('../config/environment', __dir__)
abort('The Rails environment is running in production mode!') if Rails.env.production?

require 'spec_helper'
require 'rspec/rails'

# Rails がロードされてから Rails.root を使う
# spec/support 内のユーザー作成や認証用の共通処理をまとめて読み込みます。
Dir[Rails.root.join('spec/support/**/*.rb')].each { |f| require f }

RSpec.configure do |config|
  # 各テストのDB変更をトランザクション（まとめて元に戻せる処理）で囲み、次のテストへ残さないようにします。
  config.use_transactional_fixtures = true
  # requests や models などのファイルの場所から、テストの種類を自動で判断します。
  config.infer_spec_type_from_file_location!
  # エラー表示からRails内部の呼び出しを省き、テスト側の原因を見つけやすくします。
  config.filter_rails_from_backtrace!

  # リクエストテストで sign_in などのログイン補助機能を使えるようにします。
  config.include Devise::Test::IntegrationHelpers, type: :request
end
