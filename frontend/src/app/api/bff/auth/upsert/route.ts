import { emailJson } from "@/lib/auth/emailApi";
// OAuth情報はNextAuthの検証済みコールバックからRailsへ直接渡します。
export async function POST() {
  return emailJson({ error: "not_found" }, 404);
}
