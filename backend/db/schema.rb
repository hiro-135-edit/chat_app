# This file is auto-generated from the current state of the database. Instead
# of editing this file, please use the migrations feature of Active Record to
# incrementally modify your database, and then regenerate this schema definition.
#
# This file is the source Rails uses to define your schema when running `bin/rails
# db:schema:load`. When creating a new database, `bin/rails db:schema:load` tends to
# be faster and is potentially less error prone than running all of your
# migrations from scratch. Old migrations may fail to apply correctly if those
# migrations use external dependencies or application code.
#
# It's strongly recommended that you check this file into your version control system.

ActiveRecord::Schema[7.2].define(version: 2026_12_12_010000) do
  # These are extensions that must be enabled in order to support this database
  enable_extension "plpgsql"

  create_table "bookmarks", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "room_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["room_id"], name: "index_bookmarks_on_room_id"
    t.index ["user_id", "room_id"], name: "index_bookmarks_on_user_id_and_room_id", unique: true
    t.index ["user_id"], name: "index_bookmarks_on_user_id"
  end

  create_table "email_actions", force: :cascade do |t|
    t.string "purpose", null: false
    t.string "scope_key", null: false
    t.bigint "user_id"
    t.string "email"
    t.string "original_email"
    t.string "name"
    t.string "encrypted_password"
    t.string "provider"
    t.string "provider_uid"
    t.string "nonce"
    t.string "token_digest"
    t.datetime "expires_at", null: false
    t.datetime "used_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["expires_at"], name: "index_email_actions_on_expires_at"
    t.index ["scope_key"], name: "index_email_actions_on_scope_key", unique: true
    t.index ["token_digest"], name: "index_email_actions_on_token_digest", unique: true
    t.index ["user_id"], name: "index_email_actions_on_user_id"
  end

  create_table "identities", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "provider", null: false
    t.string "uid", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["provider", "uid"], name: "index_identities_on_provider_and_uid", unique: true
    t.index ["user_id"], name: "index_identities_on_user_id"
  end

  create_table "login_events", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.string "event_id", null: false
    t.string "login_method", null: false
    t.datetime "occurred_at", null: false
    t.string "ip_address"
    t.string "browser"
    t.string "operating_system"
    t.string "device"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["created_at"], name: "index_login_events_on_created_at"
    t.index ["event_id"], name: "index_login_events_on_event_id", unique: true
    t.index ["user_id"], name: "index_login_events_on_user_id"
  end

  create_table "messages", force: :cascade do |t|
    t.text "body"
    t.bigint "room_id", null: false
    t.bigint "user_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.datetime "edited_at"
    t.index ["room_id"], name: "index_messages_on_room_id"
    t.index ["user_id"], name: "index_messages_on_user_id"
  end

  create_table "notifications", force: :cascade do |t|
    t.bigint "recipient_id", null: false
    t.bigint "actor_id", null: false
    t.bigint "room_id", null: false
    t.bigint "message_id", null: false
    t.datetime "read_at"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["actor_id"], name: "index_notifications_on_actor_id"
    t.index ["message_id"], name: "index_notifications_on_message_id"
    t.index ["recipient_id", "id"], name: "index_notifications_on_recipient_id_and_id"
    t.index ["recipient_id", "message_id"], name: "index_notifications_on_recipient_id_and_message_id", unique: true
    t.index ["recipient_id", "read_at"], name: "index_notifications_on_recipient_id_and_read_at"
    t.index ["recipient_id"], name: "index_notifications_on_recipient_id"
    t.index ["room_id"], name: "index_notifications_on_room_id"
  end

  create_table "room_visits", force: :cascade do |t|
    t.bigint "user_id", null: false
    t.bigint "room_id", null: false
    t.datetime "last_viewed_at", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["room_id"], name: "index_room_visits_on_room_id"
    t.index ["user_id", "last_viewed_at"], name: "index_room_visits_on_user_id_and_last_viewed_at"
    t.index ["user_id", "room_id"], name: "index_room_visits_on_user_id_and_room_id", unique: true
    t.index ["user_id"], name: "index_room_visits_on_user_id"
  end

  create_table "rooms", force: :cascade do |t|
    t.string "title"
    t.bigint "user_id", null: false
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["user_id"], name: "index_rooms_on_user_id"
  end

  create_table "security_mail_deliveries", force: :cascade do |t|
    t.bigint "email_action_id"
    t.bigint "login_event_id"
    t.string "dedupe_key", null: false
    t.string "token_digest"
    t.string "status", default: "pending", null: false
    t.datetime "attempted_at"
    t.datetime "delivered_at"
    t.string "failure_class"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.index ["dedupe_key"], name: "index_security_mail_deliveries_on_dedupe_key", unique: true
    t.index ["email_action_id"], name: "index_security_mail_deliveries_on_email_action_id"
    t.index ["login_event_id"], name: "index_security_mail_deliveries_on_login_event_id"
    t.index ["status", "id"], name: "index_security_mail_deliveries_on_status_and_id"
  end

  create_table "security_rate_limits", force: :cascade do |t|
    t.string "key_digest", null: false
    t.datetime "window_start", null: false
    t.integer "hits", default: 0, null: false
    t.index ["key_digest", "window_start"], name: "index_security_rate_limits_on_key_digest_and_window_start", unique: true
    t.index ["window_start"], name: "index_security_rate_limits_on_window_start"
  end

  create_table "users", force: :cascade do |t|
    t.string "name"
    t.datetime "created_at", null: false
    t.datetime "updated_at", null: false
    t.string "email", default: "", null: false
    t.string "encrypted_password", default: "", null: false
    t.datetime "email_verified_at"
    t.index "lower((email)::text)", name: "index_users_on_normalized_email", unique: true
    t.index ["email"], name: "index_users_on_email", unique: true
  end

  add_foreign_key "bookmarks", "rooms", on_delete: :cascade
  add_foreign_key "bookmarks", "users", on_delete: :cascade
  add_foreign_key "email_actions", "users", on_delete: :nullify
  add_foreign_key "identities", "users"
  add_foreign_key "login_events", "users", on_delete: :cascade
  add_foreign_key "messages", "rooms"
  add_foreign_key "messages", "users"
  add_foreign_key "notifications", "messages", on_delete: :cascade
  add_foreign_key "notifications", "rooms", on_delete: :cascade
  add_foreign_key "notifications", "users", column: "actor_id", on_delete: :cascade
  add_foreign_key "notifications", "users", column: "recipient_id", on_delete: :cascade
  add_foreign_key "room_visits", "rooms", on_delete: :cascade
  add_foreign_key "room_visits", "users", on_delete: :cascade
  add_foreign_key "rooms", "users"
  add_foreign_key "security_mail_deliveries", "email_actions", on_delete: :cascade
  add_foreign_key "security_mail_deliveries", "login_events", on_delete: :cascade
end
