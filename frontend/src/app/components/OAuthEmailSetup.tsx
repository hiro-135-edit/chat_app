"use client";
import { useState } from "react";
import { Mail } from "lucide-react";
import Link from "next/link";
import { useEmailLink } from "@/hooks/useEmailLink";
import { requestEmailAction } from "@/lib/auth/emailMessages";
export default function OAuthEmailSetup() {
  const { token, ready } = useEmailLink();
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await requestEmailAction("oauth", { token, email });
      setSent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "送信できませんでした。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="collection-page" id="main-content">
      <section className="dialog-card mx-auto my-8">
        <Mail size={32} className="text-cyan-600" aria-hidden="true" />
        <h1 className="my-5 text-xl font-bold text-slate-800">
          メールアドレスの確認
        </h1>
        <p className="mb-5 text-sm leading-relaxed text-slate-600">
          外部サービスから確認済みのメールアドレスを取得できませんでした。受信可能なアドレスを確認すると登録が完了します。
        </p>
        {sent ? (
          <p role="status" className="text-sm">
            登録可能なメールアドレスの場合、確認メールを送信します。10分以内にリンクを開き、同じ外部サービスで再度ログインしてください。登録済みの場合は、これまでの方法でログインしてください。
          </p>
        ) : ready && token ? (
          <form onSubmit={submit} className="space-y-4">
            <label className="block text-sm">
              メールアドレス
              <input
                className="text-field mt-2"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>
            <button className="button-primary" disabled={busy}>
              {busy ? "送信中…" : "認証メールを送信"}
            </button>
          </form>
        ) : ready ? (
          <p>ログイン操作からやり直してください。</p>
        ) : (
          <p role="status">読み込み中…</p>
        )}
        {error && (
          <p role="alert" className="mt-4 text-sm text-red-500">
            {error}
          </p>
        )}
        <Link href="/" className="button-secondary mt-6">
          ホームへ戻る
        </Link>
      </section>
    </main>
  );
}
