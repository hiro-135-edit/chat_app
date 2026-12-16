module Api
  module Auth
    class SecurityController < BffController
      private

      def owner_authenticated?
        identity = request.headers['X-User-Id'].to_s
        @user = User.find_by(id: identity) if identity.match?(/\A[1-9]\d{0,18}\z/)
        return true if @user

        render json: { error: 'unauthorized' }, status: :unauthorized
        false
      end

      def mail_rate_allowed?(recipient)
        allowed = SecurityRateLimit.allow?('mail:global', limit: 60, period: 60) &&
                  SecurityRateLimit.allow?("mail:cooldown:#{recipient}", limit: 1, period: 60) &&
                  SecurityRateLimit.allow?("mail:email:#{recipient}", limit: 5, period: 1800)
        rate_allowed?(allowed)
      end

      def token_rate_allowed?
        token = params[:token].to_s.first(256)
        allowed = SecurityRateLimit.allow?('verify:global', limit: 120, period: 60) &&
                  SecurityRateLimit.allow?("verify:#{token}", limit: 10, period: 900)
        rate_allowed?(allowed)
      end

      def rate_allowed?(allowed)
        return true if allowed

        response.set_header('Retry-After', '60')
        render json: { error: 'rate_limited' }, status: :too_many_requests
        false
      end

      def accepted
        render json: { message: 'verification_email_requested' }, status: :accepted
      end

      def invalid_token
        render json: { error: 'invalid_or_expired_token' }, status: :unprocessable_content
      end
    end
  end
end
