module Api
  module Auth
    class UpsertsController < BffController
      def create
        raw = params[:upsert].presence || params
        provider = raw[:provider].to_s
        uid = raw[:providerSub].to_s
        return render json: { error: 'bad_request' }, status: :bad_request unless %w[google twitter].include?(provider) && uid.present? && uid.length <= 255

        EmailAction.synchronize("oauth:#{provider}:#{uid}") do
          if (identity = Identity.includes(:user).find_by(provider: provider, uid: uid))
            return render_user(identity.user, :ok)
          end

          email = EmailAction.normalize(raw[:email])
          name = raw[:name].to_s.strip.first(100).presence || '名無しユーザー'
          # emailVerifiedはNextAuthが検証済みのGoogleプロフィールからのみ設定します。
          unless provider == 'google' && raw[:emailVerified] == true && User.mailbox?(email)
            action = EmailAction.issue!(purpose: 'oauth_setup', scope: "oauth:#{provider}:#{uid}", ttl: 15.minutes,
                                        attributes: { provider: provider, provider_uid: uid, name: name })
            return render json: { verification_required: true, setup_token: action.raw_token }, status: :accepted
          end

          user = User.where('lower(email) = ?', email).first || User.create!(email: email, name: name, password: "Aa1#{SecureRandom.hex(32)}", email_verified_at: Time.current)
          Identity.create!(user: user, provider: provider, uid: uid)
          render_user(user, :created)
        end
      rescue ActiveRecord::RecordNotUnique
        render json: { error: 'retry_login' }, status: :conflict
      rescue ActiveRecord::RecordInvalid
        render json: { error: 'validation_error' }, status: :unprocessable_content
      end

      private

      def render_user(user, status)
        render json: { railsUserId: user.id, railsUserName: user.name, railsUserEmail: user.email }, status: status
      end
    end
  end
end
