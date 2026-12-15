import type { NextAuthOptions, User, Session } from "next-auth";
import type { JWT } from "next-auth/jwt";
import CredentialsProvider from "next-auth/providers/credentials";
import GoogleProvider from "next-auth/providers/google";
import TwitterProvider from "next-auth/providers/twitter";
import { randomUUID } from "node:crypto";
import { fetchBackend } from "@/lib/bff/backend";
import type { LoginContext } from "@/lib/auth/requestContext";

type AppUser = User & { userId?: string };
type AppJWT = JWT & { userId?: string; backendUnavailable?: boolean };
type AppSession = Session & { userId?: string; error?: string };

export function createAuthOptions(context?: LoginContext): NextAuthOptions {
  // 1回の認証リクエストで同じIDを使い、コールバックの再実行でも二重送信しません。
  const loginEventId = randomUUID();
  let notificationRequested = false;
  return {
    providers: [
      GoogleProvider({
        clientId: process.env.GOOGLE_CLIENT_ID!,
        clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
        authorization: { params: { prompt: "select_account" } },
      }),
      TwitterProvider({
        clientId: process.env.TWITTER_CLIENT_ID!,
        clientSecret: process.env.TWITTER_CLIENT_SECRET!,
        version: "2.0",
      }),
      CredentialsProvider({
        name: "EmailPassword",
        credentials: { email: {}, password: {}, name: {}, mode: {}, token: {} },
        async authorize(credentials): Promise<AppUser | null> {
          if (credentials?.mode === "verify_signup") {
            if (!/^[1-9]\d{0,18}\.[a-f0-9]{64}$/.test(credentials.token ?? ""))
              throw new Error("invalid_or_expired_token");

            // Railsが一度限りの確認とユーザー作成を完了した場合だけJWTへ進めます。
            let res: Response;
            try {
              res = await fetchBackend("/api/auth/email/confirm", {
                method: "POST",
                redirect: "error",
                cache: "no-store",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ token: credentials.token }),
                signal: AbortSignal.timeout(10000),
              });
            } catch {
              throw new Error("auth_failed");
            }
            const data = await res.json().catch(() => null);
            if (!res.ok) {
              // 外部のエラー本文やトークンをNextAuthのエラーURLへ転送しません。
              const code = data?.error;
              throw new Error(
                code === "invalid_or_expired_token" || code === "rate_limited"
                  ? code
                  : "auth_failed",
              );
            }
            if (!data?.id || !data?.email) return null;

            return {
              id: String(data.id),
              userId: String(data.id),
              name: data.name ?? null,
              email: data.email,
            };
          }

          if (!credentials?.email || !credentials?.password) return null;
          const registering = credentials.mode === "register";
          const res = await fetchBackend(
            `/api/auth/${registering ? "signup" : "login"}`,
            {
              method: "POST",
              cache: "no-store",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                name: credentials.name,
                email: credentials.email,
                password: credentials.password,
              }),
              signal: AbortSignal.timeout(10000),
            },
          );
          const data = await res.json().catch(() => null);
          if (!res.ok)
            throw new Error(
              data?.error_codes?.[0] || data?.error || "auth_failed",
            );
          if (registering) throw new Error("REGISTER_OK");
          if (!data?.id || !data?.email) return null;
          return {
            id: String(data.id),
            userId: String(data.id),
            name: data.name ?? null,
            email: data.email,
          };
        },
      }),
    ],
    session: { strategy: "jwt", maxAge: 60 * 60 },
    pages: { error: "/auth/error" },
    callbacks: {
      async signIn({ account, user, profile }) {
        if (!account || account.provider === "credentials") return true;
        if (!["google", "twitter"].includes(account.provider)) return false;
        const appUser = user as AppUser;
        const claims = profile as
          { email?: string; email_verified?: boolean; hd?: string } | undefined;
        // Google管理外のアドレスは、過去に確認済みでも現在の所有者が異なる場合があります。
        const emailVerified =
          account.provider === "google" &&
          claims?.email_verified === true &&
          typeof claims.email === "string" &&
          claims.email.toLowerCase() === appUser.email?.toLowerCase() &&
          (claims.email.toLowerCase().endsWith("@gmail.com") ||
            (typeof claims.hd === "string" && claims.hd.length > 0));
        try {
          const res = await fetchBackend("/api/auth/upsert", {
            method: "POST",
            cache: "no-store",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              provider: account.provider,
              providerSub: account.providerAccountId,
              email: appUser.email,
              name: appUser.name,
              emailVerified,
            }),
            signal: AbortSignal.timeout(10000),
          });
          if (!res.ok) return false;
          const data = await res.json();
          if (data.verification_required) {
            return `${process.env.NEXTAUTH_URL}/auth/oauth-email#token=${encodeURIComponent(data.setup_token)}`;
          }
          if (!data.railsUserId) return false;
          appUser.userId = String(data.railsUserId);
          appUser.name = data.railsUserName ?? null;
          appUser.email = data.railsUserEmail ?? null;
          return true;
        } catch {
          console.error("[auth] oauth_sync_failed");
          return false;
        }
      },
      async jwt({ token, user }) {
        const t = token as AppJWT;
        if (user) {
          const u = user as AppUser;
          return {
            ...t,
            userId: u.userId,
            name: u.name,
            email: u.email,
            backendUnavailable: false,
          };
        }
        if (!t.userId) return t;
        // JWTの更新やページ移動では通知しません。削除済みユーザーの全JWTをここで拒否します。
        let res: Response;
        try {
          res = await fetchBackend("/api/auth/session_status", {
            cache: "no-store",
            headers: { "X-User-Id": String(t.userId) },
            signal: AbortSignal.timeout(5000),
          });
        } catch {
          return { ...t, backendUnavailable: true };
        }
        if (res.status === 401 || res.status === 404)
          throw new Error("session_revoked");
        if (!res.ok) return { ...t, backendUnavailable: true };
        const current = await res.json().catch(() => null);
        if (!current?.id || String(current.id) !== String(t.userId))
          return { ...t, backendUnavailable: true };
        // クライアントからのupdate({email, name})を本人情報として信頼しません。
        return {
          ...t,
          name: current.name,
          email: current.email,
          backendUnavailable: false,
        };
      },
      async session({ session, token }) {
        const t = token as AppJWT;
        const s = session as AppSession;
        s.userId = t.backendUnavailable ? undefined : t.userId;
        s.error = t.backendUnavailable ? "BackendUnavailable" : undefined;
        s.user = {
          ...s.user,
          name: t.name ?? s.user?.name ?? null,
          email: t.email ?? s.user?.email ?? null,
        };
        return s;
      },
    },
    events: {
      async signIn({ user, account }) {
        const id = (user as AppUser).userId;
        if (!id || notificationRequested) return;
        notificationRequested = true;
        try {
          // SMTPはRailsの別ワーカーが処理します。ここでは送信依頼の保存だけを行います。
          const res = await fetchBackend("/api/auth/login_notifications", {
            method: "POST",
            cache: "no-store",
            headers: {
              "Content-Type": "application/json",
              "X-User-Id": String(id),
            },
            body: JSON.stringify({
              event_id: loginEventId,
              login_method: account?.provider || "credentials",
              ...context,
            }),
            signal: AbortSignal.timeout(2000),
          });
          if (!res.ok)
            console.error("[auth] login_notification_enqueue_failed");
        } catch {
          console.error("[auth] login_notification_enqueue_failed");
        }
      },
    },
    logger: {
      error(code, metadata) {
        const detail = metadata as {
          error?: { message?: string };
          message?: string;
        };
        if (
          code === "JWT_SESSION_ERROR" &&
          (detail?.error?.message === "session_revoked" ||
            detail?.message === "session_revoked")
        )
          return;
        console.error("[auth]", code);
      },
      warn(code) {
        console.warn("[auth]", code);
      },
      debug() {},
    },
  };
}

export const authOptions = createAuthOptions();
