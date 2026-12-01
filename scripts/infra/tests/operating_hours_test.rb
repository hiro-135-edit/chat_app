# frozen_string_literal: true

require 'minitest/autorun'
require 'time'
require_relative '../../../backend/lib/operating_hours'

class OperatingHoursTest < Minitest::Test
  def setup
    @previous = ENV['ENFORCE_BUSINESS_HOURS']
    ENV['ENFORCE_BUSINESS_HOURS'] = 'true'
  end

  def teardown
    ENV['ENFORCE_BUSINESS_HOURS'] = @previous
  end

  def status(at, path = '/api/rooms')
    app = ->(_) { [200, {}, ['ok']] }
    OperatingHours.new(app, clock: -> { Time.iso8601(at) }).call('PATH_INFO' => path).first
  end

  def test_time_boundaries
    assert_equal 503, status('2026-12-01T06:59:59+09:00')
    assert_equal 200, status('2026-12-01T07:00:00+09:00')
    assert_equal 200, status('2026-12-05T18:59:59+09:00')
    assert_equal 503, status('2026-12-05T19:00:00+09:00')
    assert_equal 503, status('2026-12-06T12:00:00+09:00')
    assert_equal 200, status('2026-12-06T22:00:00Z')
  end

  def test_readiness_works_during_warm_up
    assert_equal 200, status('2026-12-01T06:00:00+09:00', '/health/ready')
    assert_equal 503, status('2026-12-01T06:00:00+09:00', '/health/not-a-probe')
  end

  def test_local_development_is_unrestricted
    ENV['ENFORCE_BUSINESS_HOURS'] = 'false'
    assert_equal 200, status('2026-12-06T12:00:00+09:00')
  end
end
