// 現在のJest設定で画面テスト前に読み込み、表示要素を比較する機能とブラウザーAPIの代用品を用意します。
import '@testing-library/jest-dom'


// Next.jsの画面移動を実行しない関数に置き換え、現在地はホーム・URLパラメーターは空として返します。
jest.mock('next/navigation', () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    refresh: jest.fn(),
    prefetch: jest.fn(),
    back: jest.fn(),
    forward: jest.fn(),
  }),
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}))

// 画面条件を調べるAPIを固定の結果で再現します。実ブラウザーの画面幅や見た目を検証する設定ではありません。
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: jest.fn().mockImplementation((query: string) => ({
    matches: false, media: query, onchange: null,
    addListener: jest.fn(), removeListener: jest.fn(),
    addEventListener: jest.fn(), removeEventListener: jest.fn(), dispatchEvent: jest.fn(),
  })),
});
// サイズ監視APIを空の処理で代用し、Mantineなどの画面部品をテスト環境でも描画できるようにします。
class ResizeObserverMock {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverMock;
// 未対応のスクロール機能を補い、呼び出しだけを記録します。
if (!HTMLElement.prototype.scrollIntoView) HTMLElement.prototype.scrollIntoView = jest.fn();
// jsdom has no layout animations; Headless UI only needs the empty-animation state.
// レイアウトのアニメーションは再現せず、「実行中のアニメーションなし」を返します。
if (!Element.prototype.getAnimations) Element.prototype.getAnimations = () => [];

// 既存のCRUDテストでは、新しい共通データ取得だけを分離します。
// CommunityFeatures.test.tsx はこのモックを解除して実際のProviderを検証します。
jest.mock('@/app/components/CommunityProvider', () => ({
  CommunityProvider: ({ children }: { children: import('react').ReactNode }) => children,
  useCommunity: () => ({
    requestLogin: jest.fn(), bookmarkIds: [], bookmarksLoading: false, bookmarkError: null,
    bookmarkBusy: new Set(), reloadBookmarks: jest.fn(), toggleBookmark: jest.fn(),
    unreadCount: 0, notificationError: null, refreshUnread: jest.fn(), updateUnreadCount: jest.fn(),
  }),
}));
