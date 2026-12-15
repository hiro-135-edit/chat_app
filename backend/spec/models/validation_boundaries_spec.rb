# frozen_string_literal: true

require 'rails_helper'

# モデルの入力チェックと編集条件を、許可される値・拒否される値の境界で確認します。
# describe は対象のまとまり、it は個別の確認、expect は期待結果との比較です。
RSpec.describe 'Domain validation boundaries' do
  # 実際に待たずに「現在時刻を固定する」「時間を進める」ための機能を使います。
  include ActiveSupport::Testing::TimeHelpers

  # let は必要になった時に作成し、テストごとに独立したユーザー・ルームを用意します。
  let(:user) { create_confirmed_user }
  let(:room) { Room.create!(title: 'room', user:) }

  describe User do
    # [パスワード, 有効かどうか]を並べ、8文字の境界や英字・数字・記号の条件を確認します。
    [
      ['Abc1234', false], ['Abc12345', true], ['Abc123456', true],
      ['abcdefgh', false], ['12345678', false], ['Abc1234!', false],
      ['Abc1234 ', false], ['日本語Ab123', false], ['', false]
    ].each do |password, valid|
      it "checks password composition and the 8-character boundary: #{password.inspect}" do
        # new は保存せずに組み立て、valid? は入力ルールを満たすかを true / false で返します。
        candidate = User.new(name: 'Alice', email: 'alice@example.com', password:)
        expect(candidate.valid?).to be(valid)
      end
    end

    it 'allows profile changes without replacing the existing password' do
      # 名前だけ変更した場合に、保存済みのパスワードのハッシュ値（照合用の変換値）が変わらないことを確認します。
      original = user.encrypted_password
      expect(user.update(name: 'Changed')).to be(true)
      # reload でDBから読み直し、メモリ上だけでなく保存後の値を確認します。
      expect(user.reload.encrypted_password).to eq(original)
      # 認証用トークンでユーザーを識別する値が、文字列のユーザーIDになっているかも確認します。
      expect(user.jwt_subject).to eq(user.id.to_s)
    end
  end

  describe Message do
    # 本文なし・空文字・空白のみ・上限500文字を超える本文は拒否される想定です。
    [nil, '', ' ', "\t\n", 'x' * 501].each do |body|
      it "rejects absent, whitespace-only or oversized messages: #{body.to_s.size} characters" do
        # build はルームに紐づくメッセージを組み立てますが、まだDBへ保存しません。
        message = room.messages.build(user:, body:)
        expect(message).not_to be_valid
        # 単に無効なだけでなく、本文に対するエラーが記録されることを確認します。
        expect(message.errors[:body]).not_to be_empty
      end
    end
    # 最小の1文字と、上限直前・上限ちょうどの499文字・500文字は有効です。
    [1, 499, 500].each do |size|
      it "accepts #{size} characters" do
        expect(room.messages.build(user:, body: 'x' * size)).to be_valid
      end
    end
    it 'requires both the room and author associations' do
      # 本文だけでルーム・投稿者がどちらも指定されていないメッセージは無効です。
      expect(Message.new(body: 'hello')).not_to be_valid
    end
    it 'checks each ownership/time condition independently' do
      # 現在時刻を固定し、投稿からちょうど1時間のメッセージを作成します。
      freeze_time do
        message = room.messages.create!(user:, body: 'hello', created_at: 1.hour.ago)
        # 未ログイン・別ユーザーは編集不可、投稿者本人は1時間ちょうどなら編集可能です。
        expect(message.editable_by?(nil)).to be(false)
        expect(message.editable_by?(create_confirmed_user)).to be(false)
        expect(message.editable_by?(user)).to be(true)
        # 時刻を1秒進め、1時間を超えると本人でも編集できなくなることを確認します。
        travel 1.second
        expect(message.editable_by?(user)).to be(false)
      end
    end
  end
end
