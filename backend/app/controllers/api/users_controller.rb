module Api
  class UsersController < Auth::SecurityController
    before_action :owner_authenticated?

    def update
      return render json: { error: 'forbidden' }, status: :forbidden unless params[:id].to_s == @user.id.to_s

      @user.with_lock do
        email = params.key?(:email) ? EmailAction.normalize(params[:email]) : @user.email
        changing = email != EmailAction.normalize(@user.email)
        if changing
          next render json: { error: 'invalid_email_format' }, status: :unprocessable_content unless User.mailbox?(email)
          next unless reauthenticated? && mail_rate_allowed?("change:#{@user.id}")

          request_email_change(email)
        end
        @user.update!(name: params[:name]) if params.key?(:name)
        render json: @user.as_json(only: %i[id name email]).merge(email_confirmation_required: changing)
      end
    rescue ActiveRecord::RecordInvalid
      render json: { error: 'validation_error' }, status: :unprocessable_content
    end

    def update_password
      @user.with_lock do
        next unless reauthenticated?
        next render json: { error: 'validation_error' }, status: :unprocessable_content unless valid_replacement?
        next unless mail_rate_allowed?("password:#{@user.id}")

        # Deviseで検証したハッシュだけを仮保存します。本人が承認するまでusersは更新しません。
        EmailAction.issue!(purpose: 'password_change', scope: "password:#{@user.id}", ttl: EmailAction::VERIFICATION_TTL,
                           attributes: { user_id: @user.id, email: @user.email, original_email: @user.email,
                                         name: @user.name, encrypted_password: @user.encrypted_password })
        accepted
      end
    end

    # 古いAPIや直接呼び出しからメール確認を迂回して削除できないようにします。
    def destroy
      render json: { error: 'email_confirmation_required' }, status: :conflict
    end

    private

    def reauthenticated?
      return false unless rate_allowed?(SecurityRateLimit.allow?("reauth:#{@user.id}", limit: 10, period: 900))

      current = params[:current_password]
      unless current.is_a?(String) && current.present? && @user.valid_password?(current)
        render json: { error: 'current_password_is_invalid' }, status: :unauthorized
        return false
      end
      return true if @user.deliverable_email?

      render json: { error: 'registered_email_unavailable' }, status: :unprocessable_content
      false
    end

    def valid_replacement?
      password = params[:password]
      return false unless password.is_a?(String) && password.present? && password.bytesize <= 72
      return false unless password == params[:password_confirmation] && password != params[:current_password]

      @user.assign_attributes(password: password, password_confirmation: params[:password_confirmation])
      @user.valid?
    end

    def request_email_change(email)
      if User.where('lower(email) = ?', email).exists?
        # 登録済みかどうかは応答に含めず、前の申請を残さないようにします。
        @user.email_actions.where(purpose: EmailAction::ADDRESS_CHANGES, used_at: nil).each(&:consume!)
      else
        EmailAction.issue_address_change!(@user, email, purpose: 'email_change_approval')
      end
    end
  end
end
