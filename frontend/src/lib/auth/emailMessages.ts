export function emailError(code?: string) {
  switch (code) {
    case "rate_limited":
      return "送信・確認の回数が上限に達しました。時間をおいてからお試しください。";
    case "invalid_or_expired_token":
      return "このリンクは使用済みか、有効期限が切れているか、無効です。メールを再送してお試しください。";
    case "unauthorized":
      return "メールを受信したアカウントでログインしてください。";
    case "current_password_is_invalid":
    case "missing_current_password":
      return "現在のパスワードを確認してください。";
    case "registered_email_unavailable":
      return "現在の登録先で確認メールを受け取れないため変更できません。";
    case "validation_error":
      return "入力内容を確認してください。";
    case "verified_email_required":
      return "この操作には確認メールを受け取れる登録済みアドレスが必要です。";
    case "invalid_email_format":
      return "メールアドレスの形式を確認してください。";
    default:
      return "処理を完了できませんでした。時間をおいてからお試しください。";
  }
}
export async function requestEmailAction(
  path: string,
  body: Record<string, unknown> = {},
) {
  const response = await fetch(`/api/bff/auth/email/${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(emailError(data?.error));
  return data;
}
