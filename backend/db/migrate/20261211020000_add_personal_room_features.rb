# frozen_string_literal: true

class AddPersonalRoomFeatures < ActiveRecord::Migration[7.2]
  def change
    create_table :bookmarks do |t|
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.references :room, null: false, foreign_key: { on_delete: :cascade }
      t.timestamps
    end
    add_index :bookmarks, %i[user_id room_id], unique: true

    create_table :room_visits do |t|
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.references :room, null: false, foreign_key: { on_delete: :cascade }
      t.datetime :last_viewed_at, null: false
      t.timestamps
    end
    add_index :room_visits, %i[user_id room_id], unique: true
    add_index :room_visits, %i[user_id last_viewed_at]

    create_table :notifications do |t|
      t.references :recipient, null: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :actor, null: false, foreign_key: { to_table: :users, on_delete: :cascade }
      t.references :room, null: false, foreign_key: { on_delete: :cascade }
      t.references :message, null: false, foreign_key: { on_delete: :cascade }
      t.datetime :read_at
      t.timestamps
    end
    add_index :notifications, %i[recipient_id message_id], unique: true
    add_index :notifications, %i[recipient_id read_at]
    add_index :notifications, %i[recipient_id id]
  end
end
