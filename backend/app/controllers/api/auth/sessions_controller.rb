# frozen_string_literal: true

# app/controllers/api/auth/sessions_controller.rb

module Api
  module Auth
    class SessionsController < SecurityController
      protect_from_forgery with: :null_session

      def create
        email = params[:email] || params.dig(:session, :email)
        password = params[:password] || params.dig(:session, :password)
        # params.digは入れ子（ネスト）の中の値を読み取る(session: { email: ..., password: ... })を読み取られるようになる

        if !email.is_a?(String) || !password.is_a?(String) || email.blank? || password.blank?
          render json: { error: 'missing_params' }, status: :bad_request
          return
        end

        email = EmailAction.normalize(email)
        return unless rate_allowed?(SecurityRateLimit.allow?("login:#{email}", limit: 15, period: 600) && SecurityRateLimit.allow?('login:global', limit: 120, period: 60))

        user = User.where('lower(email) = ?', email).first

        # 未登録の場合もbcryptを実行し、応答時間からのアドレス推測を抑えます。
        Devise::Encryptor.digest(User, password) unless user
        unless user&.valid_password?(password)
          # userある且つ、valid_password?でpasswordが正しいか確認
          render json: { error: 'invalid_credentials' }, status: :unauthorized
          return
        end

        # ：id / email / name を返す
        render json: {
          id: user.id,
          email: user.email,
          name: user.name
        }, status: :ok
      end

      def destroy
        head :no_content
      end
    end
  end
end
