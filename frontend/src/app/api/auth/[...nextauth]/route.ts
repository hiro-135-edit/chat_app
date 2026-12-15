import NextAuth from "next-auth";
import type { NextRequest } from "next/server";
import { createAuthOptions } from "@/lib/nextauth/auth";
import { loginContext } from "@/lib/auth/requestContext";

function handler(
  req: NextRequest,
  context: { params: Promise<{ nextauth: string[] }> },
) {
  return NextAuth(createAuthOptions(loginContext(req.headers)))(req, context);
}
export { handler as GET, handler as POST };
