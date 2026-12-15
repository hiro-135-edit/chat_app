"use client";
import { useEffect, useRef, useState } from "react";
import { useSession, signOut, signIn } from "next-auth/react";
import { CheckCircle2, Mail, ShieldCheck } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEmailLink } from "@/hooks/useEmailLink";
import { emailError, requestEmailAction } from "@/lib/auth/emailMessages";
import { useCommunity } from "./CommunityProvider";
import ThemeToggle from "./ThemeToggle";

const changes = [
  {
    purpose: "approve",
    path: "change/approve",
    title: "メールアドレス変更の承認",
    instructions:
      "メールに記載された変更先をご確認ください。承認すると新しいアドレスに確認リンクを送ります。",
    button: "変更先を承認する",
    result: "変更先を承認しました",
    next: "新しいメールアドレスに届くリンクを開き、30分以内に変更を確定してください。まだログインには変更前のアドレスを使用します。",
  },
  {
    purpose: "change",
    path: "change/confirm",
    title: "メールアドレス変更の確認",
    instructions: "このメールを受信したアドレスに変更します。",
    button: "メールアドレスの変更を確定する",
    result: "メールアドレスを変更しました",
    next: "今後は新しいメールアドレスを使用してください。",
  },
  {
    purpose: "password",
    path: "password/confirm",
    title: "パスワード変更の確認",
    instructions:
      "ご自身が申請した場合のみ、パスワードの変更を確定してください。",
    button: "パスワードの変更を確定する",
    result: "パスワードを変更しました",
    next: "次回から新しいパスワードでログインしてください。",
  },
];

export default function EmailVerification() {
  const link = useEmailLink();
  return <VerificationStep key={link.version} {...link} />;
}

function VerificationStep({
  token,
  purpose,
  ready,
}: ReturnType<typeof useEmailLink>) {
  const { status, update } = useSession();
  const router = useRouter();
  const { requestLogin } = useCommunity();
  const started = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [complete, setComplete] = useState(false);
  const [email, setEmail] = useState("");
  const [deletionReady, setDeletionReady] = useState(false);
  const [resendEmail, setResendEmail] = useState("");
  const [resent, setResent] = useState(false);
  const change = changes.find((entry) => entry.purpose === purpose);
  const privateAction = purpose === "delete" || !!change;

  useEffect(() => {
    if (
      !ready ||
      !token ||
      started.current ||
      status === "loading" ||
      (privateAction && status !== "authenticated")
    )
      return;

    if (purpose !== "signup" && purpose !== "delete") return;

    started.current = true;
    setBusy(true);

    async function verify() {
      try {
        if (purpose === "signup") {
          if (status === "authenticated") {
            throw new Error("ログアウトしてから登録を確定してください。");
          }

          const res = await signIn("credentials", {
            mode: "verify_signup",
            token,
            redirect: false,
            callbackUrl: "/",
          });

          if (res?.error || !res?.ok) {
            throw new Error(emailError(res?.error ?? undefined));
          }

          setComplete(true);
          router.replace("/");
          router.refresh();
        } else {
          const data = await requestEmailAction("deletion/inspect", { token });

          setEmail(data.email);
          setDeletionReady(true);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : "確認できませんでした。");
      } finally {
        setBusy(false);
      }
    }

    void verify();
  }, [ready, token, purpose, status, privateAction, router]);

  async function confirm() {
    const path = change?.path ?? (deletionReady ? "deletion/confirm" : null);
    if (busy || !path || !token || status !== "authenticated") return;
    setBusy(true);
    setError("");
    try {
      await requestEmailAction(path, { token });
      setComplete(true);
      if (purpose === "delete") await signOut({ redirect: false });
      else if (purpose === "change") await update();
    } catch (err) {
      setError(err instanceof Error ? err.message : "確認できませんでした。");
    } finally {
      setBusy(false);
    }
  }
  async function resend(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      await requestEmailAction("resend", { email: resendEmail });
      setResent(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : "送信できませんでした。");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main id="main-content" className="collection-page">
      <section className="dialog-card mx-auto my-8 !max-w-xl">
        {complete ? (
          <>
            <CheckCircle2
              className="text-cyan-600"
              size={36}
              aria-hidden="true"
            />
            <h1 className="mt-5 text-xl font-bold text-slate-800">
              {purpose === "delete"
                ? "アカウントを削除しました"
                : (change?.result ?? "登録が完了しました")}
            </h1>
            <p className="my-5 text-sm leading-relaxed text-slate-600">
              {purpose === "signup"
                ? "メールアドレスを確認し、ログインしました。トップページへ移動します。"
                : purpose === "delete"
                  ? "ログアウトしました。このアカウントのセッションは利用できません。"
                  : change?.next}
            </p>
            <Link className="button-secondary" href="/">
              ホームへ戻る
            </Link>
          </>
        ) : (
          <>
            <ShieldCheck
              className="text-cyan-600"
              size={32}
              aria-hidden="true"
            />
            <h1 className="mt-4 text-xl font-bold text-slate-800">
              {purpose === "delete"
                ? "アカウント削除の最終確認"
                : (change?.title ?? "メールアドレスの確認")}
            </h1>
            {!ready || busy ? (
              <p className="my-5" role="status">
                確認中…
              </p>
            ) : null}
            {ready && (!token || (!privateAction && purpose !== "signup")) && (
              <p className="my-5" role="alert">
                メールに記載されたリンクを再度開いてください。
              </p>
            )}
            {error && (
              <p className="my-5 text-sm text-red-500" role="alert">
                {error}
              </p>
            )}
            {privateAction && status === "unauthenticated" && (
              <div className="my-5">
                <p className="mb-4 text-sm text-slate-600">
                  変更前の情報で対象のアカウントにログインしてください。Google・Xをお使いの場合は、ログイン後にメールのリンクをもう一度開いてください。
                </p>
                <button className="button-primary" onClick={requestLogin}>
                  ログイン
                </button>
              </div>
            )}
            {purpose === "delete" &&
              deletionReady &&
              status === "authenticated" && (
                <>
                  <p className="my-4 break-all text-sm">対象：{email}</p>
                  <p className="my-4 text-sm leading-relaxed text-slate-600">
                    作成したルームとその中のメッセージ、ご自身の投稿、保存済み情報、通知、閲覧履歴、外部ログインの連携情報を削除します。元に戻せません。
                  </p>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void confirm()}
                    className="min-h-11 rounded-xl bg-red-600 px-5 py-3 font-semibold text-white disabled:opacity-50"
                  >
                    同意してアカウントを削除する
                  </button>
                </>
              )}
            {change && token && status === "authenticated" && (
              <>
                <p className="mt-4 text-sm leading-relaxed text-slate-600">
                  {change.instructions}
                </p>
                <button
                  type="button"
                  className="button-primary my-5"
                  disabled={busy}
                  onClick={() => void confirm()}
                >
                  {change.button}
                </button>
                {error && (
                  <Link
                    className="block text-sm text-cyan-600 underline"
                    href="/profile"
                  >
                    設定からもう一度申請する
                  </Link>
                )}
              </>
            )}
            {!privateAction && ready && !busy && !complete && (
              <form onSubmit={resend} className="mt-6 space-y-4">
                <p className="text-sm text-slate-600">
                  最初の確認メールの有効期限は30分、再送メールは5分です。期限切れの場合は再送してください。仮登録から24時間以上経過した場合は新規登録からやり直してください。
                </p>
                <label className="block text-sm">
                  メールアドレス
                  <input
                    type="email"
                    required
                    className="text-field mt-2"
                    value={resendEmail}
                    onChange={(e) => setResendEmail(e.target.value)}
                  />
                </label>
                <button className="button-secondary" disabled={busy}>
                  <Mail size={18} aria-hidden="true" />
                  認証メールを再送
                </button>
                {resent && (
                  <p role="status" className="text-sm text-slate-600">
                    再送可能な仮登録がある場合、メールを送信します。
                  </p>
                )}
              </form>
            )}
          </>
        )}
        <div className="mt-8">
          <ThemeToggle />
        </div>
      </section>
    </main>
  );
}
