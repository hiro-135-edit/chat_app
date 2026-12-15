import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/nextauth/auth";
import { sameOrigin, emailJson, emailProxy } from "@/lib/auth/emailApi";

export async function PATCH(req: Request) {
  if (!sameOrigin(req)) return emailJson({ error: "forbidden_origin" }, 403);
  const session = await getServerSession(authOptions);
  if (!session?.userId) return emailJson({ error: "unauthorized" }, 401);

  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body))
    return emailJson({ error: "invalid_json" }, 400);
  const userId = String(session.userId);
  return emailProxy(
    `/api/users/${userId}`,
    {
      name: body.name,
      email: body.email,
      current_password: body.current_password,
    },
    userId,
    "PATCH",
  );
}
