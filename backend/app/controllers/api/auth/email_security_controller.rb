module Api
  module Auth
    class EmailSecurityController < SecurityController
      rescue_from EmailRegistration::InvalidToken, ActiveRecord::RecordNotFound, with: :invalid_token

      def resend
        email = EmailAction.normalize(params[:email])
        return unless mail_rate_allowed?(email)

        EmailRegistration.resend(email)
        accepted
      end

      def confirm
        return unless token_rate_allowed?

        user = EmailRegistration.confirm(params[:token].to_s)
        # トークン消費とメール確認の完了後に、NextAuthがJWTを作るための情報だけを返します。
        response.set_header('Cache-Control', 'private, no-store')
        render json: { message: 'registration_complete', id: user.id, email: user.email, name: user.name }
      end

      def deletion_request
        return unless owner_authenticated?
        # 公開の仮登録・メール変更の制限で、本人の削除依頼が妨げられないようにします。
        return unless mail_rate_allowed?("delete:#{@user.id}")
        return render json: { error: 'verified_email_required' }, status: :unprocessable_content unless @user.deliverable_email?

        EmailAction.issue!(purpose: 'delete_account', scope: "delete:#{@user.id}", ttl: 15.minutes,
                           attributes: { user: @user, email: @user.email, original_email: @user.email })
        accepted
      end

      def deletion_inspect
        return unless owner_authenticated? && token_rate_allowed?

        action = deletion_action!
        render json: { email: action.email, expires_at: action.expires_at }
      end

      def deletion_confirm
        return unless owner_authenticated? && token_rate_allowed?

        action = deletion_action!
        @user.with_lock do
          action.lock!
          raise EmailRegistration::InvalidToken unless action.matches?(params[:token].to_s) && action.original_email == @user.email

          action.consume!
          @user.destroy!
        end
        reset_session
        render json: { message: 'account_deleted' }
      end

      def oauth_email
        return unless token_rate_allowed?

        action = EmailAction.resolve(params[:token].to_s, purpose: 'oauth_setup')
        raise EmailRegistration::InvalidToken unless action

        email = EmailAction.normalize(params[:email])
        return render json: { error: 'invalid_email_format' }, status: :unprocessable_content unless User.mailbox?(email)
        return unless mail_rate_allowed?(email)

        action.with_lock do
          raise EmailRegistration::InvalidToken unless action.matches?(params[:token].to_s)

          unless User.where('lower(email) = ?', email).exists?
            EmailAction.issue!(purpose: 'signup', scope: "signup:#{email}", ttl: EmailAction::VERIFICATION_TTL,
                               attributes: { email: email, name: action.name, provider: action.provider, provider_uid: action.provider_uid,
                                             encrypted_password: Devise::Encryptor.digest(User, "Aa1#{SecureRandom.hex(32)}") })
          end
          action.consume!
        end
        accepted
      end

      private

      def deletion_action!
        action = EmailAction.resolve(params[:token].to_s, purpose: 'delete_account')
        raise EmailRegistration::InvalidToken unless action && action.user_id == @user.id && action.original_email == @user.email

        action
      end
    end
  end
end
