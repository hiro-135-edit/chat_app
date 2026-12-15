// ルーム詳細ページをサーバー側で実行し、未ログインでも閲覧できることを検証します。
// 画面上のクリック処理を経由せず、ページの関数自体を呼び出します。
const mockGetServerSession = jest.fn();
const mockRedirect = jest.fn();
const mockNotFound = jest.fn();

jest.mock("next-auth", () => ({
  getServerSession: () => mockGetServerSession(),
}));
jest.mock("next/navigation", () => ({
  redirect: (path: string) => mockRedirect(path),
  notFound: () => mockNotFound(),
}));
jest.mock("@/lib/nextauth/auth", () => ({ authOptions: {} }));
jest.mock("@/app/components/RoomChat", () => ({
  __esModule: true,
  default: () => null,
}));

describe("public room page", () => {
  let RoomPage: typeof import("@/app/rooms/[roomId]/page").default;
  let fetchMock: jest.Mock;
  const redirectError = new Error("redirect to home");
  const notFoundError = new Error("room not found");
  // URLの roomId が非同期で渡されるNext.jsの呼び出し形式を再現します。
  const params = () => ({ params: Promise.resolve({ roomId: "7" }) });

  // 各テストでログイン情報と通信を初期化します。redirect・notFound は例外で処理を中断する動きも再現します。
  beforeEach(async () => {
    jest.resetModules();
    process.env.BACKEND_API_URL = "http://rails.test";
    process.env.BFF_SHARED_TOKEN = "test-token";
    mockGetServerSession.mockReset().mockResolvedValue({ userId: "10" });
    mockRedirect.mockReset().mockImplementation(() => { throw redirectError; });
    mockNotFound.mockReset().mockImplementation(() => { throw notFoundError; });
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock;
    RoomPage = (await import("@/app/rooms/[roomId]/page")).default;
  });

  // 直接URLを開いた場合もログイン状態に関係なく、共有トークン付きで取得して表示します。
  it.each([null, {}, { userId: "" }, { userId: "10" }])("renders the room regardless of session (%s)", async (session) => {
    mockGetServerSession.mockResolvedValue(session);
    fetchMock.mockResolvedValue(Response.json({
      id: 7,
      title: "Room",
      created_at_text: "2026/11/27 12:00",
      user: { id: 10, name: "Alice" },
    }));

    const page = await RoomPage(params());

    expect(page.type).toBe("main");
    expect(page.props.children[1].props.children.props).toEqual({
      roomId: 7,
      roomTitle: "Room",
      roomTime: "2026/11/27 12:00",
      userName: "Alice",
    });
    expect(mockGetServerSession).not.toHaveBeenCalled();
    expect(mockRedirect).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/rooms/7", {
      cache: "no-store",
      headers: { "X-BFF-Token": "test-token" },
    });
  });

  // Railsが404や503を返した場合、いずれも404表示の処理へ進む現在の挙動を確認します。
  it.each([404, 503])("preserves the existing not-found behavior for an upstream %i", async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));

    await expect(RoomPage(params())).rejects.toBe(notFoundError);

    expect(mockGetServerSession).not.toHaveBeenCalled();
    expect(mockNotFound).toHaveBeenCalledTimes(1);
    expect(mockRedirect).not.toHaveBeenCalled();
  });

  // 成功応答でもJSONとして読めない場合、404表示の処理へ進む現在の挙動を確認します。
  it("preserves the not-found behavior for an invalid upstream JSON response", async () => {
    fetchMock.mockResolvedValue(new Response("not JSON", { status: 200 }));

    await expect(RoomPage(params())).rejects.toBe(notFoundError);

    expect(mockNotFound).toHaveBeenCalledTimes(1);
    expect(mockRedirect).not.toHaveBeenCalled();
  });
});
