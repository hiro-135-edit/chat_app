/** @jest-environment node */

// 上の指定でブラウザー用DOMを使わず、Node.js上でAPI処理をテストします。
// BFFはブラウザーとRailsの間にあるNext.js側のAPIで、このファイルはルーム一覧・作成を確認します。
import { NextRequest } from 'next/server';

// モックは本物の代わりに結果を設定できる関数です。ログイン情報を任意に返せるようにします。
const mockGetServerSession = jest.fn();

jest.mock('next-auth', () => ({
  getServerSession: () => mockGetServerSession(),
}));

// describe はテストのまとまり、it は個別の確認、expect は期待した結果との比較です。
describe('/api/bff/rooms route', () => {
  let GET: typeof import('@/app/api/bff/rooms/route').GET;
  let POST: typeof import('@/app/api/bff/rooms/route').POST;

  beforeEach(async () => {
    // 各テストでモジュールを読み直し、テスト用の接続先・共有トークンを反映します。
    jest.resetModules();

    process.env.BACKEND_API_URL = 'http://rails.test';
    process.env.BFF_SHARED_TOKEN = 'test-token';

    // 前のログイン設定を消し、Railsへの実通信を行わない fetch に差し替えます。
    mockGetServerSession.mockReset();
    globalThis.fetch = jest.fn() as unknown as typeof fetch;

    // 環境変数とモックの設定後に、実際のGET・POST処理を読み込みます。
    const routeModule = await import('@/app/api/bff/rooms/route');
    GET = routeModule.GET;
    POST = routeModule.POST;
  });

  describe('GET /api/bff/rooms', () => {
    it('proxies to rails even when unauthenticated', async () => {
      // 準備：一覧は公開されているため、ログイン情報がなくても取得できる想定です。
      mockGetServerSession.mockResolvedValue(null);

      // Railsから2件のルームが返ってきた状況を、固定データで再現します。
      (globalThis.fetch as unknown as jest.Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          rooms: [
            { id: 1, title: 'room1' },
            { id: 2, title: 'room2' },
          ],
        }),
        text: async () =>
          JSON.stringify({
            rooms: [
              { id: 1, title: 'room1' },
              { id: 2, title: 'room2' },
            ],
          }),
      });

      // 実行：HTTPサーバーを起動せず、ルートの処理を直接呼び出します。
      const res = await GET();

      // 確認：共有トークンはNext.jsからRailsへの通信を確認するもので、ユーザーのログイン情報とは別です。
      expect(globalThis.fetch).toHaveBeenCalledWith(
        'http://rails.test/api/rooms',
        {
          headers: {
            'X-BFF-Token': 'test-token',
          },
          cache: 'no-store',
        },
      );

      // ステータス200（成功）と、呼び出し元に返すJSONの内容を確認します。
      expect(res.status).toBe(200);
      // resolves は非同期の res.json() が返す値を確認するための書き方です。
      await expect(res.json()).resolves.toEqual({
        rooms: [
          { id: 1, title: 'room1' },
          { id: 2, title: 'room2' },
        ],
      });
    });

    it('proxies to rails when ok', async () => {
      // ログイン済みの場合も、Railsから受け取ったルーム一覧を返すことを確認します。
      mockGetServerSession.mockResolvedValue({ userId: 10 });

      (globalThis.fetch as unknown as jest.Mock).mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          rooms: [
            { id: 1, title: 'room1' },
            { id: 2, title: 'room2' },
          ],
        }),
        text: async () =>
          JSON.stringify({
            rooms: [
              { id: 1, title: 'room1' },
              { id: 2, title: 'room2' },
            ],
          }),
      });

      const res = await GET();

      expect(res.status).toBe(200);
      await expect(res.json()).resolves.toEqual({
        rooms: [
          { id: 1, title: 'room1' },
          { id: 2, title: 'room2' },
        ],
      });
    });
  });

  describe('POST /api/bff/rooms', () => {
    it('returns 401 when unauthenticated', async () => {
      // 作成にはログインが必要なので、未ログインなら401（認証が必要）を返します。
      mockGetServerSession.mockResolvedValue(null);

      // ブラウザーがJSON形式のタイトルを送ったリクエストを組み立てます。
      const req = new NextRequest('http://localhost/api/bff/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'new room' }),
      });

      const res = await POST(req);
      expect(res.status).toBe(401);
      await expect(res.json()).resolves.toEqual({ error: 'unauthorized' });
    });

    it('returns 400 when title missing', async () => {
      // ログイン済みでもタイトルがなければ、400（リクエスト内容の不備）を返します。
      mockGetServerSession.mockResolvedValue({ userId: 10 });

      const req = new NextRequest('http://localhost/api/bff/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });

      const res = await POST(req);
      expect(res.status).toBe(400);
      await expect(res.json()).resolves.toEqual({ error: 'missing_title' });
    });

    it('proxies to rails when ok', async () => {
      // ログイン情報とタイトルがそろい、Railsが作成に成功した場合の応答を確認します。
      mockGetServerSession.mockResolvedValue({ userId: 10 });

      (globalThis.fetch as unknown as jest.Mock).mockResolvedValue({
        ok: true,
        status: 201,
        json: async () => ({ id: 123, title: 'new room' }),
        text: async () => JSON.stringify({ id: 123, title: 'new room' }),
      });

      const req = new NextRequest('http://localhost/api/bff/rooms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'new room' }),
      });

      const res = await POST(req);
      // 201は作成成功を表し、作成したルームのIDとタイトルも呼び出し元へ返します。
      expect(res.status).toBe(201);
      await expect(res.json()).resolves.toEqual({ id: 123, title: 'new room' });
    });
  });
});
