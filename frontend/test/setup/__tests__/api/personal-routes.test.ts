/** @jest-environment node */
import { NextRequest } from "next/server";
const mockSession = jest.fn();
jest.mock("next-auth", () => ({ getServerSession: () => mockSession() }));

describe("personal BFF boundaries", () => {
  let routes: typeof import("@/app/api/bff/personal/[...segments]/route");
  let fetchMock: jest.Mock;
  const call = (
    path: string,
    method: "GET" | "PUT" | "DELETE" | "PATCH" = "GET",
    body?: unknown,
    headers: Record<string, string> = {},
  ) => {
    const url = new URL(`https://localhost:8443/api/bff/personal/${path}`);
    const req = new NextRequest(url, {
      method,
      headers: { "Content-Type": "application/json", ...headers },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return routes[method](req, {
      params: Promise.resolve({
        segments: url.pathname.replace("/api/bff/personal/", "").split("/"),
      }),
    });
  };
  beforeEach(async () => {
    jest.resetModules();
    process.env.BACKEND_API_URL = "http://rails.test";
    process.env.BFF_SHARED_TOKEN = "server-secret";
    process.env.NEXTAUTH_URL = "https://localhost:8443";
    mockSession.mockResolvedValue({ userId: "7" });
    fetchMock = jest.fn().mockResolvedValue(Response.json({ ok: true }));
    global.fetch = fetchMock;
    routes = await import("@/app/api/bff/personal/[...segments]/route");
  });
  it.each([null, {}, { userId: "" }, { userId: "-1" }, { userId: "1oops" }])(
    "rejects missing or invalid identity %s",
    async (session) => {
      mockSession.mockResolvedValue(session);
      expect(
        (await call("bookmarks", "GET", undefined, { "X-User-Id": "99" }))
          .status,
      ).toBe(401);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([
    ["bookmarks", "GET"],
    ["bookmarks/ids", "GET"],
    ["bookmarks/9", "PUT"],
    ["bookmarks/9", "DELETE"],
    ["history", "GET"],
    ["history/9", "PUT"],
    ["history/9", "DELETE"],
    ["history", "DELETE"],
    ["notifications", "GET"],
    ["notifications/unread_count", "GET"],
    ["notifications/read_all", "PATCH"],
  ] as const)(
    "forwards only session identity for %s %s",
    async (path, method) => {
      const response = await call(
        `${path}?user_id=999`,
        method,
        method === "GET" ? undefined : { user_id: "999" },
        { "X-User-Id": "999", "X-BFF-Token": "forged" },
      );
      expect(response.status).toBe(200);
      expect(response.headers.get("Cache-Control")).toContain("no-store");
      expect(fetchMock).toHaveBeenCalledWith(
        `http://rails.test/api/${path}`,
        expect.objectContaining({
          method,
          cache: "no-store",
          headers: {
            "X-User-Id": "7",
            "Content-Type": "application/json",
            "X-BFF-Token": "server-secret",
          },
        }),
      );
      expect(fetchMock.mock.calls[0][1].body).toBeUndefined();
    },
  );
  it("allows read/unread but never forwards a submitted owner", async () => {
    await call("notifications/10", "PATCH", {
      read: false,
      user_id: "999",
      recipient_id: 999,
    });
    expect(fetchMock.mock.calls[0][1].body).toBe(
      JSON.stringify({ read: false }),
    );
  });
  it.each([{}, { read: "true" }, null])(
    "rejects invalid read state %s",
    async (body) => {
      expect((await call("notifications/1", "PATCH", body)).status).toBe(400);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it("validates notification cursors", async () => {
    expect((await call("notifications?before=1%2F2")).status).toBe(400);
    await call("notifications?before=20&user_id=999");
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://rails.test/api/notifications?before=20",
    );
  });
  it.each([
    "rooms",
    "bookmarks/0",
    "notifications/read_all/1",
    "history/1/extra",
  ])("blocks unsupported path %s", async (path) => {
    expect((await call(path, "PUT")).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("rejects cross-origin mutations", async () => {
    expect(
      (
        await call("history", "DELETE", undefined, {
          origin: "https://other.example",
        })
      ).status,
    ).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(
      (
        await call("history", "DELETE", undefined, {
          origin: "https://localhost:8443",
        })
      ).status,
    ).toBe(200);
  });
  it("preserves authorization errors and normalizes empty deletion responses", async () => {
    fetchMock.mockResolvedValueOnce(
      Response.json({ error: "not_found" }, { status: 404 }),
    );
    expect(
      (await call("notifications/8", "PATCH", { read: true })).status,
    ).toBe(404);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await expect((await call("history", "DELETE")).json()).resolves.toEqual({
      ok: true,
    });
  });
  it("handles invalid upstream JSON and network failures", async () => {
    fetchMock.mockResolvedValueOnce(new Response("bad"));
    expect((await call("bookmarks")).status).toBe(502);
    fetchMock.mockRejectedValueOnce(new Error("offline"));
    expect((await call("history")).status).toBe(502);
  });
});
