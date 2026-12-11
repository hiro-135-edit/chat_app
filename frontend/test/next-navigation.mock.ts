// test/next-navigation.mock.ts
// Next.jsの画面移動を再現する代用品です。jest.fn() は実移動せず、呼び出し回数や引数を記録します。
const push = jest.fn()
const replace = jest.fn()
const prefetch = jest.fn()

// ページ移動・戻る・更新など、画面部品が利用するルーターの形を再現します。
export const useRouter = () => ({
  push,
  replace,
  prefetch,
  back: jest.fn(),
  forward: jest.fn(),
  refresh: jest.fn(),
})

// 現在地はホーム、検索条件は空として返します。
export const usePathname = () => '/'
export const useSearchParams = () => new URLSearchParams()
// リダイレクト・404処理の呼び出しを記録します。この代用品は例外による中断までは再現しません。
export const redirect = jest.fn()
export const notFound = jest.fn()

// テストから push・replace・prefetch の呼び出し履歴を確認できるように公開します。
export const __routerMocks__ = { push, replace, prefetch }
