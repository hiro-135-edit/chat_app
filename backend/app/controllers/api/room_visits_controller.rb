# frozen_string_literal: true

module Api
  class RoomVisitsController < PersonalController
    before_action :find_room!, only: :update

    def index
      visits = @bff_user.room_visits.includes(room: :user).order(last_viewed_at: :desc, id: :desc)
      render json: visits.map { |visit| personal_room_json(visit.room).merge(last_viewed_at: visit.last_viewed_at) }
    end

    def update
      now = Time.current
      # 複数タブから再訪しても同じ行を更新し、遅いリクエストで日時を巻き戻しません。
      RoomVisit.upsert(
        { user_id: @bff_user.id, room_id: @room.id, last_viewed_at: now, created_at: now, updated_at: now },
        unique_by: %i[user_id room_id],
        on_duplicate: Arel.sql('last_viewed_at = GREATEST(room_visits.last_viewed_at, EXCLUDED.last_viewed_at), updated_at = GREATEST(room_visits.updated_at, EXCLUDED.updated_at)')
      )
      head :no_content
    end

    def destroy
      @bff_user.room_visits.where(room_id: params[:room_id]).delete_all
      head :no_content
    end

    def destroy_all
      @bff_user.room_visits.delete_all
      head :no_content
    end
  end
end
