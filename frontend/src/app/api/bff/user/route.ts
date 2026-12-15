import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/nextauth/auth";
import { emailJson } from "@/lib/auth/emailApi";
export async function DELETE() {
  const session = await getServerSession(authOptions);
  return session?.userId
    ? emailJson({ error: "email_confirmation_required" }, 409)
    : emailJson({ error: "unauthorized" }, 401);
}
