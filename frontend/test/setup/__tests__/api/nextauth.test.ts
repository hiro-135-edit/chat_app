// NextAuthの実際の認証コールバックを呼び、HTTP境界だけを置き換えて検証します。
import type {
  NextAuthOptions,
  User,
  Account,
  Session,
  Profile,
} from "next-auth";
import type { JWT } from "next-auth/jwt";
import type { CredentialsConfig } from "next-auth/providers/credentials";
let options: NextAuthOptions;
let fetchMock: jest.Mock;
let authorize: CredentialsConfig["authorize"];
const credentials = {
  email: "alice@example.test",
  password: "Password123",
  name: "Alice",
};
const account = {
  provider: "google",
  providerAccountId: "subject-1",
  type: "oauth",
} as Account;
const login = (input: Record<string, string> | undefined = credentials) =>
  authorize(input, {} as Parameters<CredentialsConfig["authorize"]>[1]);
const signIn = (
  user: User,
  provider: Account | null = account,
  profile?: Profile,
) => options.callbacks!.signIn!({ user, account: provider, profile });
const jwt = (token: JWT, extra: Record<string, unknown> = {}) =>
  options.callbacks!.jwt!({
    token,
    user: undefined,
    account: null,
    ...extra,
  } as unknown as Parameters<
    NonNullable<NonNullable<NextAuthOptions["callbacks"]>["jwt"]>
  >[0]);
const session = (token: JWT, user?: Session["user"]) =>
  options.callbacks!.session!({
    session: { expires: "2030-01-01", user },
    token,
  } as Parameters<
    NonNullable<NonNullable<NextAuthOptions["callbacks"]>["session"]>
  >[0]);
const notify = (user: User = { id: "1", userId: "1" }) =>
  options.events!.signIn!({ user, account, isNewUser: false });
beforeEach(async () => {
  jest.resetModules();
  process.env.NEXTAUTH_URL = "http://front.test";
  process.env.BACKEND_API_URL = "http://rails.test";
  process.env.BFF_SHARED_TOKEN = "test-token";
  fetchMock = jest.fn();
  global.fetch = fetchMock;
  jest.spyOn(console, "error").mockImplementation(() => {});
  options = (await import("@/lib/nextauth/auth")).createAuthOptions({
    browser: "Chrome",
    operating_system: "macOS",
    device: "PC",
  });
  const provider = options.providers.find(
    (item) => item.id === "credentials",
  ) as CredentialsConfig;
  authorize = (provider.options as CredentialsConfig).authorize;
});
afterEach(() => jest.restoreAllMocks());
describe("credentials and unverified registrations", () => {
  it.each([
    undefined,
    {},
    { email: "a@b.test" },
    { password: "secret" },
    { email: "", password: "secret" },
  ])("rejects missing credentials %j", async (input) => {
    expect(
      await authorize(
        input as Record<string, string> | undefined,
        {} as Parameters<CredentialsConfig["authorize"]>[1],
      ),
    ).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("uses Rails canonical identity and server authentication", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ id: 42, name: "Saved", email: "saved@example.test" }),
    );
    expect(await login()).toEqual({
      id: "42",
      userId: "42",
      name: "Saved",
      email: "saved@example.test",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "http://rails.test/api/auth/login",
      expect.objectContaining({
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-BFF-Token": "test-token",
        },
        body: JSON.stringify({
          name: credentials.name,
          email: credentials.email,
          password: credentials.password,
        }),
      }),
    );
  });
  it("never creates a session from an accepted pending registration", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { message: "verification_email_requested" },
        { status: 202 },
      ),
    );
    await expect(login({ ...credentials, mode: "register" })).rejects.toThrow(
      "REGISTER_OK",
    );
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://rails.test/api/auth/signup",
    );
  });
  it.each([
    [{ error_codes: ["password_too_short"] }, "password_too_short"],
    [{ error: "invalid_credentials" }, "invalid_credentials"],
    [{}, "auth_failed"],
  ])("preserves safe errors %j", async (body, error) => {
    fetchMock.mockResolvedValue(Response.json(body, { status: 422 }));
    await expect(login()).rejects.toThrow(error as string);
  });
  it.each(["", "<html>private failure</html>"])(
    "does not expose malformed backend error %s",
    async (body) => {
      fetchMock.mockResolvedValue(new Response(body, { status: 502 }));
      await expect(login()).rejects.toThrow("auth_failed");
    },
  );
  it.each([{}, { id: 1 }, { id: null }, { id: 1, email: "" }])(
    "refuses incomplete identity %j",
    async (body) => {
      fetchMock.mockResolvedValue(Response.json(body));
      expect(await login()).toBeNull();
    },
  );
  it("handles absent name without trusting submitted profile", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ id: 1, email: credentials.email }),
    );
    expect(await login()).toMatchObject({ name: null });
  });
  it("rejects transport errors without an identity", async () => {
    fetchMock.mockRejectedValue(new Error("offline"));
    await expect(login()).rejects.toThrow("offline");
  });
});
describe("one-time signup verification", () => {
  const proof = `42.${"a".repeat(64)}`;
  const verify = (input = {}) =>
    login({ mode: "verify_signup", token: proof, ...input });

  it("uses only the proof and the Rails identity, then the existing JWT/session callbacks", async () => {
    fetchMock.mockResolvedValue(
      Response.json({ id: 42, email: "saved@example.test", name: "Saved" }),
    );
    const user = await verify({
      email: "forged@example.test",
      password: "unused",
      name: "Forged",
      userId: "999",
    });
    expect(user).toEqual({
      id: "42",
      userId: "42",
      email: "saved@example.test",
      name: "Saved",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://rails.test/api/auth/email/confirm",
      expect.objectContaining({
        method: "POST",
        cache: "no-store",
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-BFF-Token": "test-token",
        },
        body: JSON.stringify({ token: proof }),
      }),
    );
    const token = await jwt({}, { user });
    expect(await session(token)).toMatchObject({
      userId: "42",
      user: { email: "saved@example.test" },
    });
    expect(JSON.stringify(token)).not.toContain(proof);
    expect(token).not.toHaveProperty("password");
  });

  it.each(["", "invalid", `0.${"a".repeat(64)}`, `42.${"a".repeat(63)}`])(
    "rejects malformed proof %s before contacting Rails",
    async (token) => {
      await expect(verify({ token })).rejects.toThrow(
        "invalid_or_expired_token",
      );
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([
    [422, "invalid_or_expired_token", "invalid_or_expired_token"],
    [429, "rate_limited", "rate_limited"],
    [500, "internal secret", "auth_failed"],
  ])(
    "refuses Rails failure %s with a safe error",
    async (status, error, expected) => {
      fetchMock.mockResolvedValue(
        Response.json(
          { error, id: 42, email: "forged@example.test" },
          { status: status as number },
        ),
      );
      await expect(verify()).rejects.toThrow(expected as string);
    },
  );
  it.each([
    {},
    { message: "registration_complete" },
    { id: 42 },
    { id: 42, email: "" },
  ])(
    "never authenticates an incomplete confirmation response %j",
    async (body) => {
      fetchMock.mockResolvedValue(Response.json(body));
      expect(await verify()).toBeNull();
    },
  );
  it("rejects malformed responses and hides transport details", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response("private backend response", { status: 502 }),
    );
    await expect(verify()).rejects.toThrow("auth_failed");
    fetchMock.mockRejectedValueOnce(new Error(`timeout with token ${proof}`));
    await expect(verify()).rejects.toThrow(/^auth_failed$/);
  });
});
describe("OAuth verified identity", () => {
  it.each([null, { ...account, provider: "credentials" }])(
    "skips upsert for %j",
    async (provider) => {
      expect(await signIn({ id: "1" }, provider)).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );
  it.each([true, false, undefined])(
    "only forwards verified provider email when claim is true (%s)",
    async (verified) => {
      fetchMock.mockResolvedValue(
        Response.json({
          railsUserId: 7,
          railsUserName: "Saved",
          railsUserEmail: "saved@example.test",
        }),
      );
      const user = { id: "provider", email: "a@example.test" };
      expect(
        await signIn(user, account, {
          email: "a@example.test",
          email_verified: verified,
          hd: "example.test",
        } as Profile),
      ).toBe(true);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).emailVerified).toBe(
        verified === true,
      );
      expect(user).toMatchObject({
        userId: "7",
        name: "Saved",
        email: "saved@example.test",
      });
    },
  );
  it.each([
    ["test@gmail.com", true],
    ["test@example.test", false],
  ] as const)(
    "only trusts Google-managed addresses without hd (%s)",
    async (email, expected) => {
      fetchMock.mockResolvedValue(Response.json({ railsUserId: 7 }));
      await signIn({ id: "provider", email }, account, {
        email,
        email_verified: true,
      } as Profile);
      expect(JSON.parse(fetchMock.mock.calls[0][1].body).emailVerified).toBe(
        expected,
      );
    },
  );
  it("does not trust mismatched verified email claims", async () => {
    fetchMock.mockResolvedValue(Response.json({ railsUserId: 7 }));
    await signIn({ id: "provider", email: "a@example.test" }, account, {
      email: "b@example.test",
      email_verified: true,
      hd: "example.test",
    } as Profile);
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).emailVerified).toBe(
      false,
    );
  });
  it("redirects unverified new OAuth users to a fragment-only setup proof", async () => {
    fetchMock.mockResolvedValue(
      Response.json(
        { verification_required: true, setup_token: "setup-proof" },
        { status: 202 },
      ),
    );
    expect(await signIn({ id: "provider" })).toBe(
      "http://front.test/auth/oauth-email#token=setup-proof",
    );
  });
  it.each(["rejected", "missing-id", "offline"])(
    "refuses %s synchronization",
    async (failure) => {
      if (failure === "offline")
        fetchMock.mockRejectedValue(new Error("secret"));
      else
        fetchMock.mockResolvedValue(
          Response.json({}, { status: failure === "rejected" ? 422 : 200 }),
        );
      expect(await signIn({ id: "provider" })).toBe(false);
    },
  );
  it("rejects unsupported providers", async () => {
    expect(await signIn({ id: "1" }, { ...account, provider: "forged" })).toBe(
      false,
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
describe("session revocation and authoritative profile", () => {
  it("initializes JWT only from the authenticated user", async () => {
    expect(
      await jwt({}, { user: { userId: "1", name: null, email: null } }),
    ).toMatchObject({
      userId: "1",
      name: null,
      email: null,
      backendUnavailable: false,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("does not fetch for an anonymous token", async () => {
    expect(await jwt({})).toEqual({});
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("ignores client profile changes and reads canonical profile without enqueueing mail", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(
        Response.json({
          id: 1,
          name: "Verified",
          email: "verified@example.test",
        }),
      ),
    );
    for (const trigger of ["update", undefined]) {
      expect(
        await jwt(
          { userId: "1" },
          {
            trigger,
            session: { userId: "999", email: "attacker@example.test" },
          },
        ),
      ).toMatchObject({
        userId: "1",
        name: "Verified",
        email: "verified@example.test",
        backendUnavailable: false,
      });
    }
    expect(
      fetchMock.mock.calls.every(
        ([url]) => url === "http://rails.test/api/auth/session_status",
      ),
    ).toBe(true);
  });
  it.each([401, 404])("revokes a deleted user JWT (%s)", async (status) => {
    fetchMock.mockResolvedValue(Response.json({}, { status }));
    await expect(jwt({ userId: "1" })).rejects.toThrow("session_revoked");
  });
  it.each(["offline", "503", "mismatch", "invalid-json"])(
    "fails closed but retains recoverable JWT during %s",
    async (failure) => {
      if (failure === "offline")
        fetchMock.mockRejectedValue(new Error("offline"));
      else if (failure === "invalid-json")
        fetchMock.mockResolvedValue(new Response("invalid"));
      else
        fetchMock.mockResolvedValue(
          Response.json({ id: 2 }, { status: failure === "503" ? 503 : 200 }),
        );
      const token = await jwt({ userId: "1" });
      expect(token).toMatchObject({ userId: "1", backendUnavailable: true });
      expect(await session(token)).toMatchObject({
        userId: undefined,
        error: "BackendUnavailable",
      });
    },
  );
  it("preserves avatar and canonical profile", async () => {
    expect(
      await session(
        { userId: "1", name: "Verified", email: "v@example.test" },
        { image: "/avatar" },
      ),
    ).toMatchObject({
      userId: "1",
      user: { name: "Verified", email: "v@example.test", image: "/avatar" },
    });
    expect(await session({})).toMatchObject({
      user: { name: null, email: null },
    });
  });
});
describe("successful login event notification", () => {
  it("deduplicates one event and includes estimated metadata", async () => {
    fetchMock.mockResolvedValue(Response.json({}, { status: 202 }));
    await notify();
    await notify();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe(
      "http://rails.test/api/auth/login_notifications",
    );
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      event_id: expect.stringMatching(/^[a-f0-9-]{36}$/),
      login_method: "google",
      browser: "Chrome",
      operating_system: "macOS",
      device: "PC",
    });
  });
  it.each(["offline", "rejected"])(
    "does not interrupt login on %s enqueue failure",
    async (failure) => {
      if (failure === "offline")
        fetchMock.mockRejectedValue(new Error("SMTP secret"));
      else fetchMock.mockResolvedValue(Response.json({}, { status: 503 }));
      await expect(notify()).resolves.toBeUndefined();
      expect(console.error).toHaveBeenCalledWith(
        "[auth] login_notification_enqueue_failed",
      );
    },
  );
  it("does not notify before a Rails identity exists", async () => {
    await notify({ id: "provider" });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
