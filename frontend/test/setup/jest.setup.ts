// test/setup/jest.setup.ts
// 画面テスト用の共通準備です。現在のJest設定では、別ファイルの jest.setup.ui.ts が選ばれています。
// jest-dom により、要素の存在やボタンの有効・無効などを expect で比較できるようにします。
import '@testing-library/jest-dom'

// Mantine/Headless UI 周りで必要になりがち
// 画面幅などの条件を調べるAPIを再現します。matches は常に false なので実際の画面サイズ判定は行いません。
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined, // deprecated
    removeListener: () => undefined, // deprecated
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => true,
  }),
})

// 要素サイズの監視APIを、処理をしない代用品で用意します。テスト環境にない機能でのエラーを防ぎます。
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
;(globalThis as unknown as { ResizeObserver?: unknown }).ResizeObserver = ResizeObserverMock

// スクロール処理も何もしない関数に差し替えます。
window.scrollTo = () => undefined

