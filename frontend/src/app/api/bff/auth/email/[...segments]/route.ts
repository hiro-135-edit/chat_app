import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/nextauth/auth";
import { emailJson, emailProxy, sameOrigin } from "@/lib/auth/emailApi";
const publicPaths = new Set(["resend", "confirm", "oauth"]);
const privatePaths = new Set([
  "deletion/request",
  "deletion/inspect",
  "deletion/confirm",
  "change/approve",
  "change/confirm",
  "password/confirm",
]);
export async function POST(
  req: Request,
  { params }: { params: Promise<{ segments: string[] }> },
) {
  if (!sameOrigin(req)) return emailJson({ error: "forbidden_origin" }, 403);
  const path = (await params).segments.join("/");
  if (!publicPaths.has(path) && !privatePaths.has(path))
    return emailJson({ error: "not_found" }, 404);
  let userId: string | undefined;
  if (privatePaths.has(path)) {
    const session = await getServerSession(authOptions);
    userId = session?.userId ? String(session.userId) : undefined;
    if (!userId) return emailJson({ error: "unauthorized" }, 401);
  }
  const raw = await req.json().catch(() => null);
  if (!raw || typeof raw !== "object" || Array.isArray(raw))
    return emailJson({ error: "invalid_json" }, 400);
  const body = {
    ...(path === "resend" || path === "oauth" ? { email: raw?.email } : {}),
    ...(path !== "resend" && path !== "deletion/request"
      ? { token: raw?.token }
      : {}),
  };
  return emailProxy(`/api/auth/email/${path}`, body, userId);
}
