require 'ipaddr'

module Api
  module Auth
    class LoginNotificationsController < SecurityController
      def create
        return unless owner_authenticated?

        event_id = params[:event_id].to_s
        method = params[:login_method].to_s
        return render json: { error: 'invalid_login_event' }, status: :bad_request unless event_id.match?(/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i) && %w[credentials google twitter].include?(method)

        LoginEvent.transaction do
          event = LoginEvent.create_or_find_by!(event_id: event_id) do |item|
            item.assign_attributes(user: @user, login_method: method, occurred_at: Time.current,
                                   ip_address: safe_ip(params[:ip_address]), browser: params[:browser].to_s.first(100),
                                   operating_system: params[:operating_system].to_s.first(100), device: params[:device].to_s.first(100))
          end
          return render json: { error: 'event_conflict' }, status: :conflict if event.user_id != @user.id

          SecurityMailDelivery.create_or_find_by!(dedupe_key: "login:#{event.event_id}") { |delivery| delivery.login_event = event }
        end
        head :accepted
      end

      def session_status
        return unless owner_authenticated?

        render json: @user.as_json(only: %i[id name email])
      end

      private

      def safe_ip(value)
        IPAddr.new(value.to_s).to_s
      rescue IPAddr::InvalidAddressError
        nil
      end
    end
  end
end
