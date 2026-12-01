# frozen_string_literal: true

# Independent of GitHub Actions delays: serve application requests only in JST hours.
class OperatingHours
  def initialize(app, clock: -> { Time.now })
    @app = app
    @clock = clock
  end

  def call(env)
    return @app.call(env) unless ENV['ENFORCE_BUSINESS_HOURS'] == 'true'
    return @app.call(env) if ['/health', '/health/ready'].include?(env['PATH_INFO'])

    now = @clock.call.getlocal('+09:00')
    return @app.call(env) if !now.sunday? && now.hour >= 7 && now.hour < 19

    [503, { 'Content-Type' => 'application/json', 'Cache-Control' => 'no-store' },
     ['{"error":"outside_operating_hours","hours":"Mon-Sat 07:00-19:00 Asia/Tokyo"}']]
  end
end
