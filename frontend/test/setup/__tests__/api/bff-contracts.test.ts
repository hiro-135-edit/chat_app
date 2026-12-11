// BFF（ブラウザーとRailsをつなぐNext.js API）の入出力が、既存の仕様どおりかを確認します。
// 実際の通信はモックに置き換え、URL・ユーザーID・ステータス・本文を expect で比較します。
import { NextRequest } from "next/server";

const mockGetServerSession = jest.fn();
jest.mock("next-auth", () => ({
  getServerSession: () => mockGetServerSession(),
}));
jest.mock("@/lib/nextauth/auth", () => ({ authOptions: {} }));

describe("BFF request and response contracts", () => {
  let rooms: typeof import("@/app/api/bff/rooms/route");
  let room: typeof import("@/app/api/bff/rooms/[roomId]/route");
  let messages: typeof import("@/app/api/bff/messages/route");
  let message: typeof import("@/app/api/bff/messages/[messageId]/route");
  let confirm: typeof import("@/app/api/bff/confirm/route");
  let password: typeof import("@/app/api/bff/auth/password/route");
  let fetchMock: jest.Mock;
  // Next.jsから渡される非同期のURLパラメーターを再現します。
  const roomContext = () => ({ params: Promise.resolve({ roomId: "7" }) });
  const messageContext = () => ({ params: Promise.resolve({ messageId: "9" }) });
  // パス・HTTPメソッド・任意の本文を指定して、テスト用リクエストを作ります。
  const request = (path: string, method = "GET", body?: unknown) =>
    new NextRequest(`http://localhost/api/bff/${path}`, {
      method,
      ...(body === undefined
        ? {}
        : { headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
    });

  // テストごとに接続先とログイン情報を初期化し、通信を差し替えてから各APIを読み込みます。
  beforeEach(async () => {
    jest.resetModules();
    process.env.BACKEND_API_URL = "http://rails.test";
    process.env.BFF_SHARED_TOKEN = "test-token";
    mockGetServerSession.mockReset().mockResolvedValue({ userId: "10" });
    fetchMock = jest.fn();
    globalThis.fetch = fetchMock;
    [rooms, room, messages, message, confirm, password] = await Promise.all([
      import("@/app/api/bff/rooms/route"),
      import("@/app/api/bff/rooms/[roomId]/route"),
      import("@/app/api/bff/messages/route"),
      import("@/app/api/bff/messages/[messageId]/route"),
      import("@/app/api/bff/confirm/route"),
      import("@/app/api/bff/auth/password/route"),
    ]);
  });

  // 一覧側・詳細側の作成処理で、本文に指定された別人のIDを採用せず、ログイン情報のIDで作成します。
  it.each(["collection", "detail"])("preserves the %s room creation endpoint and session-derived owner", async (endpoint) => {
    fetchMock.mockResolvedValue(Response.json({ id: 7, title: "room" }, { status: 200 }));
    const handler = endpoint === "collection" ? rooms.POST : room.POST;
    const response = await handler(request("rooms", "POST", { title: "room", user_id: "999" }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ id: 7, title: "room" });
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-BFF-Token": "test-token" },
      body: JSON.stringify({ title: "room", user_id: "10" }),
    });
  });

  // ログイン情報・ユーザーID・タイトルが欠けた各条件で、通信前に対応するエラーを返します。
  it.each([
    [null, { title: "room" }, 401, "unauthorized"],
    [{}, { title: "room" }, 400, "no_user_id"],
    [{ userId: "10" }, {}, 400, "missing_title"],
  ])("validates room creation before contacting Rails (%s)", async (session, body, status, error) => {
    mockGetServerSession.mockResolvedValue(session);
    const response = await rooms.POST(request("rooms", "POST", body));
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual({ error });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // 壊れたJSONでも、タイトル不足として400を返す既存の応答を確認します。
  it("preserves missing_title for malformed JSON", async () => {
    const response = await room.POST(new NextRequest("http://localhost/api/bff/rooms/7", {
      method: "POST", body: "{",
    }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "missing_title" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // 未ログインでもルーム詳細を取得でき、ユーザーの認証情報はRailsへ送りません。
  it.each([null, {}, { userId: "" }])("allows public room detail reads (%s)", async (session) => {
    mockGetServerSession.mockResolvedValue(session);
    fetchMock.mockResolvedValue(Response.json({ id: 7 }));
    const response = await room.GET(request("rooms/7"), roomContext());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ id: 7 });
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/rooms/7", {
      cache: "no-store", headers: { "X-BFF-Token": "test-token" },
    });
    expect(mockGetServerSession).not.toHaveBeenCalled();
  });

  // ログイン済みなら共有トークン付きで詳細を取得し、キャッシュを使わず成功応答を200に整えます。
  it("allows authenticated room detail reads with no-store and the shared token", async () => {
    fetchMock.mockResolvedValue(Response.json({ id: 7 }, { status: 202 }));
    const response = await room.GET(request("rooms/7"), roomContext());
    expect(response.status).toBe(200);
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/rooms/7", {
      cache: "no-store", headers: { "X-BFF-Token": "test-token" },
    });
    expect(mockGetServerSession).not.toHaveBeenCalled();
  });

  // Railsの入力エラーは、422というステータスとエラー本文を変えずに返します。
  it("forwards Rails errors without replacing their status or body", async () => {
    fetchMock.mockResolvedValue(Response.json({ errors: ["invalid"] }, { status: 422 }));
    const response = await rooms.POST(request("rooms", "POST", { title: "room" }));
    expect(response.status).toBe(422);
    await expect(response.json()).resolves.toEqual({ errors: ["invalid"] });
  });

  // Railsのエラー本文がJSONでなければ、元のステータスと共通エラー名を返します。
  it("preserves rails_error for a non-JSON upstream error", async () => {
    fetchMock.mockResolvedValue(new Response("upstream unavailable", { status: 503 }));
    const response = await rooms.GET();
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({ error: "rails_error" });
  });

  // ルーム取得の成功応答がJSONでなければ、現在の処理では null を返します。
  it("preserves a null body on successful non-JSON room reads", async () => {
    fetchMock.mockResolvedValue(new Response("not json", { status: 200 }));
    const response = await rooms.GET();
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toBeNull();
  });

  // Railsの204（削除成功・本文なし）を、画面側が扱う200と { ok: true } に変換します。
  it.each(["rooms", "messages"])("maps a %s deletion with no upstream body to 200/ok", async (resource) => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const response = resource === "rooms"
      ? await room.DELETE(request("rooms/7", "DELETE"), roomContext())
      : await message.DELETE(request("messages/9?roomId=7", "DELETE"), messageContext());
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledWith(
      `http://rails.test/api/rooms/7${resource === "messages" ? "/messages/9" : ""}`,
      expect.objectContaining({
        method: "DELETE", cache: "no-store",
        headers: expect.objectContaining({ "X-BFF-Token": "test-token", "X-User-Id": "10" }),
      }),
    );
  });

  // 削除権限がない場合の403とエラー本文を、そのまま画面側へ返します。
  it("preserves a forbidden message deletion", async () => {
    fetchMock.mockResolvedValue(Response.json({ error: "forbidden" }, { status: 403 }));
    const response = await message.DELETE(request("messages/9?roomId=7", "DELETE"), messageContext());
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toEqual({ error: "forbidden" });
  });

  // 公開のメッセージ取得でもルームIDは必須です。
  it("requires roomId on public message reads", async () => {
    mockGetServerSession.mockResolvedValue(null);
    const response = await messages.GET(request("messages"));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: "missing_room_id" });
    expect(mockGetServerSession).not.toHaveBeenCalled();
  });

  // 未ログイン・ログイン済みのどちらでも本文を閲覧でき、共有トークンだけでRailsへ問い合わせます。
  it.each([null, {}, { userId: "10" }])("allows public message reads (%s)", async (session) => {
    mockGetServerSession.mockResolvedValue(session);
    const data = [{ id: 9, body: "hello", user: { id: 10, name: "Alice" } }];
    fetchMock.mockResolvedValue(Response.json(data));
    const response = await messages.GET(request("messages?roomId=7"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual(data);
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/rooms/7/messages", {
      method: "GET", cache: "no-store",
      headers: { "X-BFF-Token": "test-token" },
    });
    expect(mockGetServerSession).not.toHaveBeenCalled();
  });

  // 閲覧を公開しても、未ログインからの書き込みは本人を装うIDを送ってもRailsへ到達しません。
  it.each(["POST", "PATCH", "DELETE"])("rejects anonymous message %s requests before contacting Rails", async (method) => {
    mockGetServerSession.mockResolvedValue(null);
    const body = { body: "forged post", user_id: "10" };
    const response = method === "POST"
      ? await messages.POST(request("messages?roomId=7", method, body))
      : method === "PATCH"
        ? await message.PATCH(request("messages/9?roomId=7", method, body), messageContext())
        : await message.DELETE(request("messages/9?roomId=7", method), messageContext());

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: "unauthorized" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  // 投稿・編集とも、ログイン情報のユーザーIDで送信し、Railsのステータスと本文を維持します。
  it.each(["POST", "PATCH"])("forwards %s message identity, body and upstream status", async (method) => {
    fetchMock.mockResolvedValue(Response.json({ id: 9, body: "hello" }, { status: 202 }));
    const response = method === "POST"
      ? await messages.POST(request("messages?roomId=7", method, { body: "hello", user_id: "999" }))
      : await message.PATCH(request("messages/9?roomId=7", method, { body: "hello", user_id: "999" }), messageContext());
    expect(response.status).toBe(202);
    await expect(response.json()).resolves.toEqual({ id: 9, body: "hello" });
    expect(fetchMock).toHaveBeenCalledWith(
      `http://rails.test/api/rooms/7/messages${method === "PATCH" ? "/9" : ""}`,
      {
        method,
        headers: { "Content-Type": "application/json", "X-BFF-Token": "test-token", "X-User-Id": "10" },
        body: JSON.stringify({ body: "hello", user_id: "10" }),
      },
    );
  });

  // メッセージ取得の応答がJSONでない場合は、成功ステータスでも rails_error を返す既存の挙動を確認します。
  it("preserves rails_error on a successful non-JSON message response", async () => {
    fetchMock.mockResolvedValue(new Response("not json", { status: 200 }));
    const response = await messages.GET(request("messages?roomId=7"));
    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ error: "rails_error" });
  });

  // 確認トークンに + や & が含まれても、URL用の変換を保ったままRailsへ送ることを確認します。
  it("forwards an encoded confirmation token", async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    await confirm.GET(request("confirm?token=a%2Bb%26c"));
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/confirm?token=a%2Bb%26c", {
      cache: "no-store", headers: { "X-BFF-Token": "test-token" },
    });
  });

  // パスワード変更の応答がJSONでない時、ステータスに応じた成功・失敗文を補うことを確認します。
  it.each([200, 422])("retains password-specific empty-body handling (%i)", async (status) => {
    fetchMock.mockResolvedValue(new Response("not json", { status }));
    const response = await password.PATCH(request("auth/password", "PATCH", {
      current_password: "old", password: "new", password_confirmation: "new", user_id: "999",
    }));
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual(status === 200
      ? { message: "password_updated" }
      : { error: "password_update_failed" });
    expect(fetchMock).toHaveBeenCalledWith("http://rails.test/api/user/password", {
      method: "PATCH", cache: "no-store",
      headers: { "Content-Type": "application/json", "X-BFF-Token": "test-token" },
      body: JSON.stringify({ user_id: "10", current_password: "old", password: "new", password_confirmation: "new" }),
    });
  });
});
