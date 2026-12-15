import { emailJson } from "@/lib/auth/emailApi";
// 認証トークンをクエリに載せる古いGET方式は使用しません。
export async function GET() {
  return emailJson({ error: "use_email_verification_page" }, 410);
}
