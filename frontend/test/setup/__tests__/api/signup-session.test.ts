// NextAuth本体を通してCSRF検証・JWT暗号化・HttpOnly Cookie・通知を確認します。
// 外部HTTP通信とNext.jsのリクエストコンテキストだけを代用します。
import { NextRequest } from "next/server";
import { decode } from "next-auth/jwt";

let mockHeaders: Headers;
let mockCookies: Map<string, string>;
jest.mock("next/headers", () => ({
  headers: async () => mockHeaders,
  cookies: async () => ({
    getAll: () => Array.from(mockCookies, ([name, value]) => ({ name, value })),
  }),
}));

let route: typeof import("@/app/api/auth/[...nextauth]/route");
let fetchMock: jest.Mock;
const origin = "https://front.test";
const proof = `42.${"a".repeat(64)}`;
const secret = "isolated-signup-session-test-secret-000000000000";
const identity = { id: 42, name: "Verified", email: "verified@example.test" };
const sessionCookie = "__Secure-next-auth.session-token";

async function request(action: string, body?: Record<string, string>) {
  mockHeaders = new Headers({ "user-agent": "Mozilla Chrome/120" });
  if (body)
    mockHeaders.set("content-type", "application/x-www-form-urlencoded");
  const req = new NextRequest(`${origin}/api/auth/${action}`, {
    method: body ? "POST" : "GET",
    headers: mockHeaders,
    ...(body ? { body: new URLSearchParams(body).toString() } : {}),
  });
  const res = await route[body ? "POST" : "GET"](req, {
    params: Promise.resolve({ nextauth: action.split("/") }),
  });
  const cookies = res.headers.getSetCookie();
  for (const cookie of cookies) {
    const [pair] = cookie.split(";");
    const separator = pair.indexOf("=");
    mockCookies.set(
      pair.slice(0, separator),
      decodeURIComponent(pair.slice(separator + 1)),
    );
  }
  return res;
}

async function verify(extra: Record<string, string> = {}) {
  const csrf = await request("csrf");
  const { csrfToken } = await csrf.json();
  return request("callback/credentials", {
    csrfToken,
    mode: "verify_signup",
    token: proof,
    callbackUrl: "/",
    json: "true",
    ...extra,
  });
}

beforeEach(async () => {
  jest.resetModules();
  process.env.NEXTAUTH_URL = origin;
  process.env.NEXTAUTH_SECRET = secret;
  process.env.BACKEND_API_URL = "http://rails.test";
  process.env.BFF_SHARED_TOKEN = "test-bff-token";
  mockCookies = new Map();
  fetchMock = jest.fn(async (url: string) => {
    if (url.endsWith("/email/confirm") || url.endsWith("/session_status"))
      return Response.json(identity);
    if (url.endsWith("/login_notifications"))
      return Response.json({}, { status: 202 });
    throw new Error("Unexpected backend request");
  });
  global.fetch = fetchMock;
  jest.spyOn(console, "error").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  route = await import("@/app/api/auth/[...nextauth]/route");
});
afterEach(() => jest.restoreAllMocks());

it("issues the existing secure session cookie, redirects home and sends one login notification", async () => {
  const response = await verify();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ url: `${origin}/` });
  const cookie = response.headers
    .getSetCookie()
    .find((value: string) => value.startsWith(`${sessionCookie}=`));
  expect(cookie).toContain("HttpOnly");
  expect(cookie).toContain("Secure");
  expect(cookie).toContain("SameSite=Lax");
  expect(cookie).not.toContain(proof);
  const token = await decode({ token: mockCookies.get(sessionCookie), secret });
  expect(token).toMatchObject({
    sub: "42",
    userId: "42",
    email: identity.email,
  });
  expect(Number(token?.exp)).toBeGreaterThan(Number(token?.iat));
  const expires = cookie!.match(/Expires=([^;]+)/)![1];
  expect(
    Math.abs(new Date(expires).getTime() - Date.now() - 3600_000),
  ).toBeLessThan(2000);
  expect(token).not.toHaveProperty("password");
  expect(JSON.stringify(token)).not.toContain(proof);
  const session = await request("session");
  expect(await session.json()).toMatchObject({
    userId: "42",
    user: { email: identity.email },
  });
  const notifications = fetchMock.mock.calls.filter(([url]) =>
    url.endsWith("/login_notifications"),
  );
  expect(notifications).toHaveLength(1);
  expect(JSON.parse(notifications[0][1].body)).toMatchObject({
    login_method: "credentials",
  });
  expect(notifications[0][1].headers["X-User-Id"]).toBe("42");
});

it.each(["invalid_or_expired_token", "rate_limited"])(
  "issues no session or notification when Rails rejects the proof (%s)",
  async (error) => {
    fetchMock.mockResolvedValue(
      Response.json(
        { error },
        { status: error === "rate_limited" ? 429 : 422 },
      ),
    );
    const response = await verify();
    expect(response.status).toBe(401);
    expect((await response.json()).url).toContain(`error=${error}`);
    expect(mockCookies.has(sessionCookie)).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toContain("/email/confirm");
  },
);

it("rejects missing CSRF protection before consuming the email proof", async () => {
  await verify({ csrfToken: "forged" });
  expect(fetchMock).not.toHaveBeenCalled();
  expect(mockCookies.has(sessionCookie)).toBe(false);
});

it("does not create a session or notification when registration is only pending", async () => {
  fetchMock.mockResolvedValue(
    Response.json({ message: "verification_email_requested" }, { status: 202 }),
  );
  const response = await verify({
    mode: "register",
    email: identity.email,
    password: "Password1234",
  });
  expect((await response.json()).url).toContain("error=REGISTER_OK");
  expect(mockCookies.has(sessionCookie)).toBe(false);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toContain("/signup");
});

it("retains the successful session if the login notification service is unavailable", async () => {
  fetchMock.mockImplementation(async (url: string) => {
    if (url.endsWith("/email/confirm")) return Response.json(identity);
    throw new Error("notification unavailable");
  });
  const response = await verify();
  expect(await response.json()).toEqual({ url: `${origin}/` });
  expect(mockCookies.has(sessionCookie)).toBe(true);
});

it("does not redirect the successful login to an external callback URL", async () => {
  const response = await verify({ callbackUrl: "https://attacker.test" });
  expect((await response.json()).url).toBe(origin);
});
