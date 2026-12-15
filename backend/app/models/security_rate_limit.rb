class SecurityRateLimit < ApplicationRecord
  def self.allow?(key, limit:, period:)
    digest = OpenSSL::HMAC.hexdigest('SHA256', EmailAction.secret, key)
    EmailAction.synchronize("rate:#{digest}") do
      # 再送制限は分の境界をまたいでも、前回の受付から60秒空けます。
      if limit == 1
        next false if exists?(key_digest: digest, window_start: (Time.current - period)..)

        create!(key_digest: digest, window_start: Time.current, hits: 1)
        next true
      end

      start = Time.at((Time.current.to_i / period) * period).utc
      record = find_or_create_by!(key_digest: digest, window_start: start)
      next false if record.hits >= limit

      record.increment!(:hits)
      true
    end
  end
end
