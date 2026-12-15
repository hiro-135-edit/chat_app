# spec/spec_helper.rb
# Railsを必要としない設定も含めた、RSpec全体の共通設定です。
RSpec.configure do |config|
  # expect による結果の比較方法を設定します。期待する条件と違うと、そのテストは失敗します。
  config.expect_with :rspec do |expectations|
    # 独自の比較条件をつなげた時、失敗メッセージにその条件も表示します。
    expectations.include_chain_clauses_in_custom_matcher_descriptions = true
  end

  # expect はif文のような処理の分岐ではなく、期待した結果と違う場合にテストを失敗させるための記述です。

  config.mock_with :rspec do |mocks|
    # 実在するオブジェクトのメソッドを差し替える際、メソッドの存在と引数の形を確認します。
    mocks.verify_partial_doubles = true
  end

  # モックは本物の処理の代用品で、テスト中だけ戻り値や呼び出し履歴を管理できます。

  # 共通のテスト準備に付けた分類情報を、その準備を利用するテストグループにも適用します。
  config.shared_context_metadata_behavior = :apply_to_host_groups
end
