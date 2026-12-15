import { NextResponse } from "next/server";
import { fetchBackend } from "@/lib/bff/backend";

export function sameOrigin(req: Request) {
  if (req.headers.get("sec-fetch-site") === "cross-site") return false;
  const origin = req.headers.get("origin");
  // Originを送らないクライアントでも、フォーム等の単純リクエストは受け付けません。
  if (!origin)
    return (
      req.headers.get("content-type")?.split(";")[0].trim().toLowerCase() ===
      "application/json"
    );
  return origin === new URL(process.env.NEXTAUTH_URL || req.url).origin;
}
export const emailJson = (data: unknown, status = 200) =>
  NextResponse.json(data, {
    status,
    headers: {
      "Cache-Control": "private, no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
export async function emailProxy(
  path: string,
  body: unknown,
  userId?: string,
  method: "POST" | "PATCH" = "POST",
) {
  try {
    const res = await fetchBackend(path, {
      method,
      redirect: "error",
      cache: "no-store",
      headers: {
        "Content-Type": "application/json",
        ...(userId ? { "X-User-Id": userId } : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10000),
    });
    const data = await res.json().catch(() => null);
    const response = emailJson(
      data ?? { error: "backend_unavailable" },
      data ? res.status : 502,
    );
    if (res.status === 429) response.headers.set("Retry-After", "60");
    return response;
  } catch {
    return emailJson({ error: "backend_unavailable" }, 502);
  }
}
