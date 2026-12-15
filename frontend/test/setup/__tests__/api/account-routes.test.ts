// セッションの本人ID、入力項目の制限、CSRF防止、旧削除経路の閉鎖を検証します。
import { NextRequest } from "next/server";
const mockSession = jest.fn();
jest.mock("next-auth", () => ({ getServerSession: () => mockSession() }));
jest.mock("@/lib/nextauth/auth", () => ({ authOptions: {} }));
let fetchMock: jest.Mock;
let routes: {
  login: typeof import("@/app/api/bff/auth/login/route");
  signup: typeof import("@/app/api/bff/auth/signup/route");
  upsert: typeof import("@/app/api/bff/auth/upsert/route");
  profile: typeof import("@/app/api/bff/profile/route");
  user: typeof import("@/app/api/bff/user/route");
  password: typeof import("@/app/api/bff/auth/password/route");
  email: typeof import("@/app/api/bff/auth/email/[...segments]/route");
};
const request = (
  method: string,
  body: unknown = {},
  origin?: string,
  raw?: string,
) =>
  new NextRequest("http://front.test/api/bff/test", {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(origin ? { origin } : {}),
    },
    body: raw ?? JSON.stringify(body),
  });
const email = (path: string, body: unknown = {}, origin?: string) =>
  routes.email.POST(request("POST", body, origin), {
    params: Promise.resolve({ segments: path.split("/") }),
  });
beforeEach(async () => {
  jest.resetModules();
  process.env.BACKEND_API_URL = "http://rails.test";
  process.env.NEXTAUTH_URL = "http://front.test";
  process.env.BFF_SHARED_TOKEN = "test-token";
  mockSession.mockReset().mockResolvedValue({ userId: "12" });
  fetchMock = jest.fn();
  global.fetch = fetchMock;
  jest.spyOn(console, "error").mockImplementation(() => {});
  routes = {
    login: await import("@/app/api/bff/auth/login/route"),
    signup: await import("@/app/api/bff/auth/signup/route"),
    upsert: await import("@/app/api/bff/auth/upsert/route"),
    profile: await import("@/app/api/bff/profile/route"),
    user: await import("@/app/api/bff/user/route"),
    password: await import("@/app/api/bff/auth/password/route"),
    email: await import("@/app/api/bff/auth/email/[...segments]/route"),
  };
});
afterEach(() => jest.restoreAllMocks());
it.each(["login", "signup"] as const)(
  "%s only forwards permitted fields with the server token",
  async (route) => {
    fetchMock.mockResolvedValue(
      Response.json({ message: "accepted" }, { status: 202 }),
    );
    const response = await routes[route].POST(
      request("POST", {
        name: "Alice",
        email: "a@example.test",
        password: "Password123",
        user_id: "999",
        admin: true,
      }),
    );
    expect(response.status).toBe(202);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      ...(route === "signup" ? { name: "Alice" } : {}),
      email: "a@example.test",
      password: "Password123",
    });
    expect(fetchMock.mock.calls[0][1].headers["X-BFF-Token"]).toBe(
      "test-token",
    );
  },
);
it.each(["login", "signup"] as const)(
  "%s rejects malformed JSON and cross-origin requests",
  async (route) => {
    expect(
      (await routes[route].POST(request("POST", {}, undefined, "{"))).status,
    ).toBe(400);
    expect(
      (await routes[route].POST(request("POST", {}, "https://attacker.test")))
        .status,
    ).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
it.each(["offline", "non-json", "rate-limit"])(
  "handles %s without exposing internal data",
  async (failure) => {
    if (failure === "offline")
      fetchMock.mockRejectedValue(new Error("internal secret"));
    else
      fetchMock.mockResolvedValue(
        failure === "non-json"
          ? new Response("internal secret", { status: 500 })
          : Response.json({ error: "rate_limited" }, { status: 429 }),
      );
    const response = await routes.signup.POST(request("POST"));
    expect(response.status).toBe(failure === "rate-limit" ? 429 : 502);
    expect(await response.json()).toEqual({
      error: failure === "rate-limit" ? "rate_limited" : "backend_unavailable",
    });
    if (failure === "rate-limit")
      expect(response.headers.get("retry-after")).toBe("60");
  },
);
it("does not expose OAuth identity creation to browser-supplied claims", async () => {
  expect((await routes.upsert.POST()).status).toBe(404);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("requires email confirmation instead of the legacy password-only deletion", async () => {
  expect((await routes.user.DELETE()).status).toBe(409);
  expect(fetchMock).not.toHaveBeenCalled();
});
it.each([null, {}, { userId: "" }])(
  "protects profile/deletion with session %j",
  async (state) => {
    mockSession.mockResolvedValue(state);
    expect((await routes.profile.PATCH(request("PATCH"))).status).toBe(401);
    expect((await routes.user.DELETE()).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
it("updates only the session owner and permitted profile fields", async () => {
  fetchMock.mockResolvedValue(
    Response.json({ id: 12, email_confirmation_required: true }),
  );
  expect(
    (
      await routes.profile.PATCH(
        request("PATCH", {
          name: "Alice",
          email: "a@example.test",
          current_password: "old",
          password: "untrusted",
          user_id: 999,
          admin: true,
        }),
      )
    ).status,
  ).toBe(200);
  expect(fetchMock).toHaveBeenCalledWith(
    "http://rails.test/api/users/12",
    expect.objectContaining({
      method: "PATCH",
      headers: expect.objectContaining({
        "X-User-Id": "12",
        "X-BFF-Token": "test-token",
      }),
      body: JSON.stringify({
        name: "Alice",
        email: "a@example.test",
        current_password: "old",
      }),
    }),
  );
});
it.each(["profile", "password"] as const)(
  "%s rejects cross-origin mutation",
  async (route) => {
    expect(
      (await routes[route].PATCH(request("PATCH", {}, "https://attacker.test")))
        .status,
    ).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
it.each([
  [null, {}, 401, "unauthorized"],
  [{}, {}, 400, "no_user_id"],
  [{ userId: "12" }, {}, 400, "missing_current_password"],
  [{ userId: "12" }, { current_password: "old" }, 400, "missing_password"],
  [
    { userId: "12" },
    { current_password: "old", password: "next" },
    400,
    "missing_password_confirmation",
  ],
])("validates password input %j %j", async (state, body, status, error) => {
  mockSession.mockResolvedValue(state);
  const response = await routes.password.PATCH(request("PATCH", body));
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error });
  expect(fetchMock).not.toHaveBeenCalled();
});
it.each([202, 401, 422, 429])(
  "preserves password result %i and authenticated identity",
  async (status) => {
    fetchMock.mockResolvedValue(
      Response.json({ message: "result" }, { status }),
    );
    expect(
      (
        await routes.password.PATCH(
          request("PATCH", {
            current_password: "old",
            password: "next",
            password_confirmation: "next",
            user_id: "999",
          }),
        )
      ).status,
    ).toBe(status);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).user_id).toBe("12");
    expect(fetchMock.mock.calls[0][1].headers["X-User-Id"]).toBe("12");
  },
);
it("handles password transport failure", async () => {
  fetchMock.mockRejectedValue(new Error("secret"));
  expect(
    (
      await routes.password.PATCH(
        request("PATCH", {
          current_password: "old",
          password: "next",
          password_confirmation: "next",
        }),
      )
    ).status,
  ).toBe(502);
});
it.each([
  "deletion/request",
  "deletion/inspect",
  "deletion/confirm",
  "change/approve",
  "change/confirm",
  "password/confirm",
])("protects email action %s and never trusts supplied owner", async (path) => {
  mockSession.mockResolvedValue(null);
  expect((await email(path, { user_id: 999 })).status).toBe(401);
  expect(fetchMock).not.toHaveBeenCalled();
  mockSession.mockResolvedValue({ userId: "12" });
  fetchMock.mockResolvedValue(Response.json({ ok: true }));
  expect(
    (
      await email(path, {
        token: "proof",
        user_id: 999,
        email: "attacker@example.test",
      })
    ).status,
  ).toBe(200);
  expect(fetchMock.mock.calls[0][1].headers["X-User-Id"]).toBe("12");
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual(
    path === "deletion/request" ? {} : { token: "proof" },
  );
});
it.each(["resend", "confirm", "oauth"])(
  "allows public %s without trusting owner/verification claims",
  async (path) => {
    mockSession.mockResolvedValue(null);
    fetchMock.mockResolvedValue(Response.json({ ok: true }));
    expect(
      (
        await email(path, {
          email: "a@example.test",
          token: "proof",
          emailVerified: true,
          user_id: 999,
        })
      ).status,
    ).toBe(200);
    expect(fetchMock.mock.calls[0][1].headers["X-User-Id"]).toBeUndefined();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      ...(path !== "confirm" ? { email: "a@example.test" } : {}),
      ...(path !== "resend" ? { token: "proof" } : {}),
    });
  },
);
it("rejects unknown action and cross-origin email requests without forwarding", async () => {
  expect((await email("unknown")).status).toBe(404);
  expect((await email("resend", {}, "https://attacker.test")).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});
it("rejects malformed private requests and cross-site form posts before forwarding", async () => {
  const action = () => ({
    params: Promise.resolve({ segments: ["deletion", "request"] }),
  });
  const malformed = request("POST", {}, undefined, "{");
  expect((await routes.email.POST(malformed, action())).status).toBe(400);
  expect(
    (await routes.profile.PATCH(request("PATCH", {}, undefined, "{"))).status,
  ).toBe(400);
  const form = new Request(
    "http://front.test/api/bff/auth/email/deletion/request",
    { method: "POST", body: "{}" },
  );
  expect((await routes.email.POST(form, action())).status).toBe(403);
  const cross = request("POST");
  cross.headers.set("sec-fetch-site", "cross-site");
  expect((await routes.email.POST(cross, action())).status).toBe(403);
  expect(fetchMock).not.toHaveBeenCalled();
});
