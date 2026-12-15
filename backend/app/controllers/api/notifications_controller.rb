# frozen_string_literal: true

module Api
  class NotificationsController < PersonalController
    def index
      scope = @bff_user.notifications.order(id: :desc)
      if params[:before].present?
        return render json: { error: 'invalid_cursor' }, status: :bad_request unless params[:before].to_s.match?(/\A[1-9]\d*\z/)

        scope = scope.where('id < ?', params[:before])
      end
      items = scope.includes(:actor, :room, :message).limit(31).to_a
      more = items.length > 30
      items = items.first(30)
      render json: {
        notifications: items.map do |notification|
          notification.as_json(only: %i[id room_id created_at read_at]).merge(
            actor_name: notification.actor.name,
            room_title: notification.room.title,
            message_preview: notification.message.body.truncate(140)
          )
        end,
        unread_count: @bff_user.notifications.unread.count,
        next_cursor: more ? items.last.id : nil
      }
    end

    def unread_count
      render json: { unread_count: @bff_user.notifications.unread.count }
    end

    def update
      notification = @bff_user.notifications.find_by(id: params[:id])
      return render json: { error: 'not_found' }, status: :not_found unless notification
      return render json: { error: 'invalid_read_state' }, status: :bad_request unless [true, false].include?(params[:read])

      notification.update!(read_at: params[:read] ? (notification.read_at || Time.current) : nil)
      render json: { read_at: notification.read_at, unread_count: @bff_user.notifications.unread.count }
    end

    def read_all
      now = Time.current
      @bff_user.notifications.unread.update_all(read_at: now, updated_at: now)
      render json: { read_at: now, unread_count: @bff_user.notifications.unread.count }
    end
  end
end
