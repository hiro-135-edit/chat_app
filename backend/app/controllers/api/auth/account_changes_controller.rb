module Api
  module Auth
    class AccountChangesController < SecurityController
      before_action :owner_authenticated?, :token_rate_allowed?
      rescue_from EmailRegistration::InvalidToken, ActiveRecord::RecordNotFound,
                  ActiveRecord::RecordInvalid, ActiveRecord::RecordNotUnique, with: :invalid_token

      # 現在の宛先へのリンクを、新しい宛先でのみ受け取れる別のリンクに置き換えます。
      def approve
        with_change('email_change_approval') do |action|
          next unless mail_rate_allowed?(action.email)

          EmailAction.issue_address_change!(@user, action.email, purpose: 'email_change_verification')
          accepted
        end
      end

      def confirm
        with_change('email_change_verification') do |action|
          raise EmailRegistration::InvalidToken if User.where('lower(email) = ?', action.email).exists?

          @user.update!(email: action.email, email_verified_at: Time.current)
          finish_change('email_updated')
        end
      end

      def confirm_password
        with_change('password_change') do |action|
          raise EmailRegistration::InvalidToken if action.encrypted_password.blank?

          @user.update!(encrypted_password: action.encrypted_password)
          finish_change('password_updated')
        end
      end

      private

      def with_change(purpose)
        @user.with_lock do
          action = EmailAction.resolve(params[:token].to_s, purpose: purpose)
          raise EmailRegistration::InvalidToken unless action && action.user_id == @user.id && action.original_email == @user.email

          yield action
        end
      end

      def finish_change(message)
        # 変更前の認証情報で申請した他のリンクも、同じトランザクション内で失効させます。
        @user.email_actions.where(used_at: nil, purpose: EmailAction::ACCOUNT_ACTIONS).each(&:consume!)
        render json: { message: message }
      end
    end
  end
end
