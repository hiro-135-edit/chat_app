module Api
  module Auth
    class RegistrationsController < SecurityController
      def create
        # 既存クライアントのregistration.emailも受け付け、トップレベルの値を優先します。
        nested = params[:registration]
        input_email = if params.key?(:email)
                        params[:email]
                      elsif nested.is_a?(ActionController::Parameters)
                        nested[:email]
                      end
        # 必須項目の検証
        %i[name email password].each do |field|
          value = field == :email ? input_email : params[field]

          unless value.is_a?(String) && value.present?
            return render json: { error: "missing_#{field}" },
                          status: :unprocessable_content
          end
        end

        # リクエスト回数制限
        return unless rate_allowed?(
          SecurityRateLimit.allow?('signup:global', limit: 20, period: 60)
        )

        # メールアドレスの正規化
        email = EmailAction.normalize(input_email)

        # 仮登録情報の生成
        registration = EmailRegistration.new(
          name: params[:name],
          email: email,
          password: params[:password]
        )

        # 登録情報の検証
        errors = registration.validation_errors

        if errors.any?
          return render json: {
            error: 'validation_error',
            error_codes: errors
          }, status: :unprocessable_content
        end

        # メール送信回数制限
        return unless mail_rate_allowed?(email)

        # 仮登録・メール送信依頼
        registration.request
        accepted
      end
    end
  end
end
