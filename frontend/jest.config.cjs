// eslint-disable-next-line @typescript-eslint/no-require-imports
const nextJest = require('next/jest')

// Jestの実行設定です。Next.jsの設定を取り込み、画面テストとAPIテストで実行環境を分けます。
const createJestConfig = nextJest({ dir: './' })

const baseConfig = {
  // アプリの @/ という読み込み名を src に対応させ、スタイルファイルはテスト用の代用品に置き換えます。
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/src/$1',
    '\\.(css|less|scss|sass)$': '<rootDir>/test/__mocks__/fileMock.js',
  },
}

// Next.jsが生成する設定を取得してから、以下のプロジェクト共通設定を追加します。
module.exports = async () => {
  const nextConfig = await createJestConfig(baseConfig)()

  return {
    ...nextConfig,
    // 実行範囲の計測対象をsrc内のTypeScriptにし、型定義だけのファイルは除外します。
    collectCoverageFrom: ['src/**/*.{ts,tsx}', '!src/**/*.d.ts'],
    // 計測結果をターミナル表示・JSONの集計・LCOV形式で出力します。
    coverageReporters: ['text', 'json-summary', 'lcov'],
    // 計測を有効にした実行では、全体で行80%・分岐70%を下回るとチェックが失敗します。
    coverageThreshold: {
      global: { lines: 80, branches: 70 },
    },
    projects: [
      {
        ...nextConfig,
        // 画面テストはjsdom（ブラウザーのDOMを再現する環境）を使い、UI用の準備ファイルを読み込みます。
        displayName: 'ui',
        testEnvironment: 'jsdom',
        testMatch: ['<rootDir>/test/setup/__tests__/ui/**/*.test.(ts|tsx)'],
        setupFilesAfterEnv: ['<rootDir>/test/setup/jest.setup.ui.ts'],
      },
      {
        ...nextConfig,
        // APIテストはNode.js環境を使い、API用の準備ファイルを読み込みます。
        displayName: 'api',
        testEnvironment: 'node',
        testMatch: ['<rootDir>/test/setup/__tests__/api/**/*.test.(ts|tsx)'],
        setupFilesAfterEnv: ['<rootDir>/test/setup/jest.setup.api.ts'],
      },
    ],
  }
}
