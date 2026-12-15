# frozen_string_literal: true

module Api
  class BookmarksController < PersonalController
    before_action :find_room!, only: :update

    def index
      bookmarks = @bff_user.bookmarks.includes(room: :user).order(created_at: :desc, id: :desc)
      render json: bookmarks.map { |bookmark| personal_room_json(bookmark.room) }
    end

    def ids
      render json: { room_ids: @bff_user.bookmarks.pluck(:room_id) }
    end

    def update
      # create_or_find_by! とDBのユニーク制約で、同時送信にも対応します。
      @bff_user.bookmarks.create_or_find_by!(room: @room)
      render json: { saved: true, room_id: @room.id }
    end

    def destroy
      @bff_user.bookmarks.where(room_id: params[:room_id]).delete_all
      render json: { saved: false, room_id: params[:room_id].to_i }
    end
  end
end
