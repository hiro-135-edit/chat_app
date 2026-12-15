# frozen_string_literal: true

require 'active_support/core_ext/integer/time'

# The test environment is used exclusively to run your application's
# test suite. You never need to work with it otherwise. Remember that
# your test database is "scratch space" for the test suite and is wiped
# and recreated between test runs. Don't rely on the data there!

# テスト時だけ使うRails設定です。メール送信・ファイル保存・エラー処理などの動作を指定します。
Rails.application.configure do
  # Settings specified here will take precedence over those in config/application.rb.
  # ここで設定したメールURLは、このファイル後半の default_url_options で上書きされます。
  config.action_mailer.default_url_options = { host: 'localhost', port: 3000 }
  # While tests run files are not watched, reloading is not necessary.
  # テスト中はファイルの変更監視と再読み込みを行いません。
  config.enable_reloading = false

  # Eager loading loads your entire application. When running a single test locally,
  # this is usually not necessary, and can slow down your test suite. However, it's
  # recommended that you enable it in continuous integration systems to ensure eager
  # loading is working properly before deploying your code.
  # CI（自動検証環境）ではアプリ全体を起動時に読み込み、読み込みエラーも検出します。
  config.eager_load = ENV['CI'].present?

  # Configure public file server for tests with Cache-Control for performance.
  # 静的ファイルの応答に、1時間キャッシュできることを示すヘッダーを付けます。
  config.public_file_server.headers = { 'Cache-Control' => "public, max-age=#{1.hour.to_i}" }

  # Show full error reports and disable caching.
  # 詳しいエラー表示を有効にし、コントローラーのキャッシュと保存型のキャッシュを無効にします。
  config.consider_all_requests_local = true
  config.action_controller.perform_caching = false
  config.cache_store = :null_store

  # Render exception templates for rescuable exceptions and raise for other exceptions.
  # Railsが応答に変換できる例外はエラーページにし、それ以外はテストへ例外として返します。
  config.action_dispatch.show_exceptions = :rescuable

  # Disable request forgery protection in test environment.
  # テスト環境ではCSRF（別サイトからの不正送信を防ぐ）チェックを無効にします。
  config.action_controller.allow_forgery_protection = false

  # Store uploaded files on the local file system in a temporary directory.
  # アップロード先には、テスト用に設定したストレージを使います。
  config.active_storage.service = :test

  # Disable caching for Action Mailer templates even if Action Controller
  # caching is enabled.
  # メールの表示内容をキャッシュしない設定です。
  config.action_mailer.perform_caching = false

  # Tell Action Mailer not to deliver emails to the real world.
  # The :test delivery method accumulates sent emails in the
  # ActionMailer::Base.deliveries array.
  # メールは実送信せず、ActionMailer::Base.deliveries に保存してテストから確認できるようにします。
  config.action_mailer.delivery_method = :test

  # Unlike controllers, the mailer instance doesn't have any context about the
  # incoming request so you'll need to provide the :host parameter yourself.
  # メール内リンクのホスト名を指定します。この後の設定が先頭の localhost 設定に優先します。
  config.action_mailer.default_url_options = { host: 'www.example.com' }

  # Print deprecation notices to the stderr.
  # 古い機能の利用に関する通知を、標準エラー出力へ表示します。
  config.active_support.deprecation = :stderr

  # Raise exceptions for disallowed deprecations.
  # 禁止対象に指定した古い機能が使われた場合は、通知だけでなく例外にします。
  config.active_support.disallowed_deprecation = :raise

  # Tell Active Support which deprecation messages to disallow.
  # 禁止対象の一覧です。現在は追加の対象を指定していません。
  config.active_support.disallowed_deprecation_warnings = []

  # Raises error for missing translations.
  # config.i18n.raise_on_missing_translations = true

  # Annotate rendered view with file names.
  # config.action_view.annotate_rendered_view_with_filenames = true

  # Raise error when a before_action's only/except options reference missing actions.
  # 事前処理の only・except に存在しないアクション名が書かれていたら、エラーとして検出します。
  config.action_controller.raise_on_missing_callback_actions = true
end
