// Next.jsの画面移動をモック（呼び出しを記録する代用品）にします。
// 実際の移動は行わず、現在地をホーム、検索条件を空として画面部品をテストできます。
jest.mock("next/navigation", () => ({
  useRouter: () => ({
    push: jest.fn(),
    replace: jest.fn(),
    refresh: jest.fn(),
    back: jest.fn(),
    prefetch: jest.fn(),
  }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(),
}));
