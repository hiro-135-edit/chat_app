import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/nextauth/auth";
import { sameOrigin, emailJson, emailProxy } from "@/lib/auth/emailApi";

export async function PATCH(request: Request) {
  if (!sameOrigin(request))
    return emailJson({ error: "forbidden_origin" }, 403);
  const session = await getServerSession(authOptions);
  if (!session) return emailJson({ error: "unauthorized" }, 401);
  if (!session.userId) return emailJson({ error: "no_user_id" }, 400);

  const body = await request.json().catch(() => null);
  for (const field of [
    "current_password",
    "password",
    "password_confirmation",
  ]) {
    if (typeof body?.[field] !== "string" || !body[field])
      return emailJson({ error: `missing_${field}` }, 400);
  }

  const userId = String(session.userId);
  return emailProxy(
    "/api/user/password",
    {
      user_id: userId,
      current_password: body.current_password,
      password: body.password,
      password_confirmation: body.password_confirmation,
    },
    userId,
    "PATCH",
  );
}
