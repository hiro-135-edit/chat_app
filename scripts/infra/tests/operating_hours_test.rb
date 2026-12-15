# frozen_string_literal: true

# Rails全体を起動せず、営業時間によるアクセス制限の処理をMinitestで検証します。
require 'minitest/autorun'
require 'time'
require_relative '../../../backend/lib/operating_hours'

class OperatingHoursTest < Minitest::Test
  # 各テストの前に現在の設定を保存し、営業時間の制限を有効にします。
  def setup
    @previous = ENV['ENFORCE_BUSINESS_HOURS']
    ENV['ENFORCE_BUSINESS_HOURS'] = 'true'
  end

  # テスト終了後は元の環境変数に戻し、他のテストへ設定を残しません。
  def teardown
    ENV['ENFORCE_BUSINESS_HOURS'] = @previous
  end

  # 常に200を返す疑似アプリを用意し、固定時刻とURLを渡して制限処理後のステータスだけを取り出します。
  def status(at, path = '/api/rooms')
    app = ->(_) { [200, {}, ['ok']] }
    OperatingHours.new(app, clock: -> { Time.iso8601(at) }).call('PATH_INFO' => path).first
  end

  # 7時の開始・19時の終了・日曜休止を境界の前後で確認し、UTC表記でも日本時間で判定されるか調べます。
  def test_time_boundaries
    assert_equal 503, status('2026-12-01T06:59:59+09:00')
    assert_equal 200, status('2026-12-01T07:00:00+09:00')
    assert_equal 200, status('2026-12-05T18:59:59+09:00')
    assert_equal 503, status('2026-12-05T19:00:00+09:00')
    assert_equal 503, status('2026-12-06T12:00:00+09:00')
    assert_equal 200, status('2026-12-06T22:00:00Z')
  end

  # 準備時間中でも正しい稼働確認URLだけは通し、似た別のURLは503で拒否することを確認します。
  def test_readiness_works_during_warm_up
    assert_equal 200, status('2026-12-01T06:00:00+09:00', '/health/ready')
    assert_equal 503, status('2026-12-01T06:00:00+09:00', '/health/not-a-probe')
  end

  # 制限を無効にした環境では、日曜でも通常の200応答を返すことを確認します。
  def test_local_development_is_unrestricted
    ENV['ENFORCE_BUSINESS_HOURS'] = 'false'
    assert_equal 200, status('2026-12-06T12:00:00+09:00')
  end
end
