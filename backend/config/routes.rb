# frozen_string_literal: true

# backend/config/routes.rb

Rails.application.routes.draw do
  get '/health', to: proc { [200, { 'Content-Type' => 'text/plain' }, ['ok']] }
  get '/health/ready', to: proc {
    begin
      ActiveRecord::Base.connection.select_value('SELECT 1')
      [200, { 'Content-Type' => 'text/plain' }, ['ready']]
    rescue ActiveRecord::ActiveRecordError
      [503, { 'Content-Type' => 'text/plain' }, ['unavailable']]
    end
  }

  devise_for :users, skip: %i[registrations sessions], defaults: { format: :json } # 既存

  namespace :api do
    get 'bookmarks/ids', to: 'bookmarks#ids'
    resources :bookmarks, only: %i[index update destroy], param: :room_id
    delete 'history', to: 'room_visits#destroy_all'
    resources :history, controller: 'room_visits', only: %i[index update destroy], param: :room_id
    get 'notifications/unread_count', to: 'notifications#unread_count'
    patch 'notifications/read_all', to: 'notifications#read_all'
    resources :notifications, only: %i[index update]
    resource :user, only: [:destroy] do # => DELETE /api/user resourcesは複数形ではなく単数形
      patch :password, to: 'users#update_password'
    end
    resources :users, only: [:update]
    resources :rooms, only: %i[index create show destroy] do
      resources :messages, only: %i[index create show update destroy]
    end
    namespace :auth do
      post 'email/resend', to: 'email_security#resend'
      post 'email/confirm', to: 'email_security#confirm'
      post 'email/oauth', to: 'email_security#oauth_email'
      post 'email/change/approve', to: 'account_changes#approve'
      post 'email/change/confirm', to: 'account_changes#confirm'
      post 'email/password/confirm', to: 'account_changes#confirm_password'
      post 'email/deletion/request', to: 'email_security#deletion_request'
      post 'email/deletion/inspect', to: 'email_security#deletion_inspect'
      post 'email/deletion/confirm', to: 'email_security#deletion_confirm'
      post 'login_notifications', to: 'login_notifications#create'
      get 'session_status', to: 'login_notifications#session_status'
      post :signup, to: 'registrations#create'   # 自前SignUp(API)
      post :login,  to: 'sessions#create'        # 自前Login(API)
      delete :logout, to: 'sessions#destroy'     # 自前Logout(API)
      post :upsert, to: 'upserts#create'         # OAuth upsert(API)
    end
  end
end

# 各要素の意味（Railsの文脈）
# Railsの resources などでよく使い、「許可するアクション（メソッド名）」を列挙します。
# index：一覧（例：GET /api/rooms）
# create：作成（例：POST /api/rooms）
# show：詳細（例：GET /api/rooms/:id）
# update：更新（例：PATCH /api/rooms/:id）
