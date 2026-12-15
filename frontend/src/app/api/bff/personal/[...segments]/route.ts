import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/nextauth/auth";
import { fetchBackend } from "@/lib/bff/backend";

const routes: Record<string, RegExp> = {
  GET: /^(bookmarks(?:\/ids)?|history|notifications(?:\/unread_count)?)$/,
  PUT: /^(bookmarks|history)\/[1-9]\d*$/,
  DELETE: /^(bookmarks\/[1-9]\d*|history(?:\/[1-9]\d*)?)$/,
  PATCH: /^notifications\/(read_all|[1-9]\d*)$/,
};
const json = (body: unknown, status = 200) =>
  NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

async function handle(
  req: NextRequest,
  { params }: { params: Promise<{ segments: string[] }> },
) {
  const session = await getServerSession(authOptions);
  const userId = String(session?.userId ?? "");
  if (!/^[1-9]\d*$/.test(userId)) return json({ error: "unauthorized" }, 401);
  const { segments } = await params;
  const path = segments.join("/");
  if (!routes[req.method]?.test(path)) return json({ error: "not_found" }, 404);
  if (req.method !== "GET") {
    const origin = req.headers.get("origin");
    const expectedOrigin = new URL(process.env.NEXTAUTH_URL || req.url).origin;
    if (origin && origin !== expectedOrigin)
      return json({ error: "forbidden_origin" }, 403);
  }
  let body: string | undefined;
  if (req.method === "PATCH" && path !== "notifications/read_all") {
    const data = await req.json().catch(() => null);
    if (typeof data?.read !== "boolean")
      return json({ error: "invalid_read_state" }, 400);
    body = JSON.stringify({ read: data.read });
  }
  let query = "";
  if (req.method === "GET" && path === "notifications") {
    const before = req.nextUrl.searchParams.get("before");
    if (before !== null) {
      if (!/^[1-9]\d*$/.test(before))
        return json({ error: "invalid_cursor" }, 400);
      query = `?before=${encodeURIComponent(before)}`;
    }
  }
  try {
    const response = await fetchBackend(`/api/${path}${query}`, {
      method: req.method,
      cache: "no-store",
      headers: { "X-User-Id": userId, "Content-Type": "application/json" },
      ...(body ? { body } : {}),
      signal: AbortSignal.timeout(10000),
    });
    if (response.status === 204) return json({ ok: true });
    const data = await response.json().catch(() => null);
    if (!data) return json({ error: "invalid_backend_response" }, 502);
    return json(data, response.status);
  } catch {
    return json({ error: "backend_unavailable" }, 502);
  }
}

export { handle as GET, handle as PUT, handle as DELETE, handle as PATCH };
