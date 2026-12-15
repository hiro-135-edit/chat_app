# frozen_string_literal: true

module Api
  # 公開APIと分離し、BFFの共有トークンとサーバー由来の本人IDの両方を必須にします。
  class PersonalController < BffController
    before_action :authenticate_bff_user!

    private

    def authenticate_bff_user!
      identity = request.headers['X-User-Id'].to_s
      @bff_user = User.find_by(id: identity) if identity.match?(/\A[1-9]\d*\z/)
      render json: { error: 'unauthorized' }, status: :unauthorized unless @bff_user
    end

    def personal_room_json(room)
      room.as_json(
        only: %i[id title user_id created_at],
        methods: :created_at_text,
        include: { user: { only: %i[id name] } }
      )
    end

    def find_room!
      @room = Room.find_by(id: params[:room_id])
      render json: { error: 'room_not_found' }, status: :not_found unless @room
    end
  end
end
