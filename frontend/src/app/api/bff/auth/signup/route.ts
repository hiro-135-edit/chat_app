import { emailJson, emailProxy, sameOrigin } from "@/lib/auth/emailApi";

export async function POST(req: Request) {
  if (!sameOrigin(req)) return emailJson({ error: "forbidden_origin" }, 403);
  const body = await req.json().catch(() => null);
  if (!body) return emailJson({ error: "invalid_json" }, 400);
  return emailProxy("/api/auth/signup", {
    name: body.name,
    email: body.email,
    password: body.password,
  });
}