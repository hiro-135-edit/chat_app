class AddEmailSecurity < ActiveRecord::Migration[7.2]
  def change
    add_column :users, :email_verified_at, :datetime
    add_index :users, 'lower(email)', unique: true, name: 'index_users_on_normalized_email'

    create_table :email_actions do |t|
      t.string :purpose, null: false
      t.string :scope_key, null: false
      t.references :user, foreign_key: { on_delete: :nullify }
      t.string :email
      t.string :original_email
      t.string :name
      t.string :encrypted_password
      t.string :provider
      t.string :provider_uid
      t.string :nonce
      t.string :token_digest
      t.datetime :expires_at, null: false
      t.datetime :used_at
      t.timestamps
    end
    add_index :email_actions, :scope_key, unique: true
    add_index :email_actions, :token_digest, unique: true
    add_index :email_actions, :expires_at

    create_table :login_events do |t|
      t.references :user, null: false, foreign_key: { on_delete: :cascade }
      t.string :event_id, null: false
      t.string :login_method, null: false
      t.datetime :occurred_at, null: false
      t.string :ip_address
      t.string :browser
      t.string :operating_system
      t.string :device
      t.timestamps
    end
    add_index :login_events, :event_id, unique: true
    add_index :login_events, :created_at

    create_table :security_mail_deliveries do |t|
      t.references :email_action, foreign_key: { on_delete: :cascade }
      t.references :login_event, foreign_key: { on_delete: :cascade }
      t.string :dedupe_key, null: false
      t.string :token_digest
      t.string :status, null: false, default: 'pending'
      t.datetime :attempted_at
      t.datetime :delivered_at
      t.string :failure_class
      t.timestamps
    end
    add_index :security_mail_deliveries, :dedupe_key, unique: true
    add_index :security_mail_deliveries, %i[status id]

    create_table :security_rate_limits do |t|
      t.string :key_digest, null: false
      t.datetime :window_start, null: false
      t.integer :hits, null: false, default: 0
    end
    add_index :security_rate_limits, %i[key_digest window_start], unique: true
    add_index :security_rate_limits, :window_start
  end
end
