"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { emailError } from "@/lib/auth/emailMessages";
import { toast } from "@/lib/toastPopup";

type Props = {
  initialName: string;
  initialEmail: string;
  userId: string;
};

const ProfileForm = ({ initialName, initialEmail, userId }: Props) => {
  const [name, setName] = useState(initialName);
  const [email, setEmail] = useState(initialEmail);
  const [registeredEmail, setRegisteredEmail] = useState(initialEmail);
  const [currentPassword, setCurrentPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [emailNotice, setEmailNotice] = useState("");
  const { update } = useSession();
  const PLACEHOLDER_EMAIL_RE = /^oauth-[^@]+@example\.invalid$/i;
  const needsEmailUpdate = PLACEHOLDER_EMAIL_RE.test(registeredEmail.trim());
  const isNewAddress = (value: string) =>
    value.trim().toLowerCase() !== registeredEmail.trim().toLowerCase();
  const changingEmail = isNewAddress(email);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    if (busy) return;
    if (changingEmail && !currentPassword.trim()) {
      toast.error("現在のパスワードを入力してください");
      return;
    }
    setBusy(true);
    setEmailNotice("");
    try {
      const res = await fetch("/api/bff/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          ...(changingEmail
            ? { email, current_password: currentPassword }
            : {}),
        }),
      });

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        toast.error(emailError(data?.error));
        return;
      }

      setCurrentPassword("");
      const registered = data?.email ?? registeredEmail;
      setRegisteredEmail(registered);
      setEmail(registered);
      if (data?.email_confirmation_required) {
        setEmailNotice(
          "変更可能な場合、現在のメールアドレスに承認メールを送信します。承認後、新しいアドレスに届くメールで変更を確定してください。各リンクの有効期限は10分です。",
        );
      }
      await update();
      toast.success(
        data?.email_confirmation_required
          ? "メールアドレスの変更を受け付けました"
          : "プロフィールを更新しました",
      );
    } catch {
      toast.error("通信エラーが発生しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="bg-white rounded-2xl shadow-sm border border-slate-100 p-6 md:p-8 "
      suppressHydrationWarning
    >
      {/* アイコン＋ユーザーID */}
      <div className="flex flex-col ">
        <p className="font-semibold text-cyan-400  text-base sm:text-lg">
          ユーザーID{" "}
          <span className=" font-mono font-normal text-slate-800">
            {userId}
          </span>
        </p>
      </div>

      {/* フォーム本体 */}
      <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
        {/* ユーザー名 */}
        <div>
          <label
            htmlFor="name"
            className="block text-sm sm:text-base font-semibold text-cyan-400  mb-1"
          >
            ユーザー名
          </label>
          <input
            id="name"
            type="text"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-cyan-400  bg-slate-50"
            value={name}
            disabled={busy}
            onChange={(e) => setName(e.target.value)}
            suppressHydrationWarning
          />
        </div>

        {/* メールアドレス */}
        <div>
          <label
            htmlFor="email"
            className="block text-sm sm:text-base font-semibold text-cyan-400 mb-1"
          >
            メールアドレス
          </label>
          <input
            id="email"
            type="email"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-800 focus:outline-none focus:ring-2 focus:ring-cyan-400 focus:border-cyan-400 bg-slate-50"
            value={email}
            disabled={busy}
            required
            autoComplete="email"
            onChange={(e) => {
              setEmail(e.target.value);
              setEmailNotice("");
              if (!isNewAddress(e.target.value)) setCurrentPassword("");
            }}
            suppressHydrationWarning
          />
          {emailNotice && (
            <p role="status" className="mt-3 text-sm text-cyan-600">
              {emailNotice}
            </p>
          )}
          {needsEmailUpdate && (
            <p className="mt-2 text-xs text-red-500">
              ※
              現在のメールアドレスは仮のものです。確認メールを受信できないため、ここでは変更できません。
            </p>
          )}
        </div>

        {changingEmail && !needsEmailUpdate && (
          <div>
            <label
              htmlFor="profile-current-password"
              className="mb-1 block text-sm font-semibold text-cyan-400"
            >
              現在のパスワード
            </label>
            <input
              id="profile-current-password"
              type="password"
              autoComplete="current-password"
              required
              disabled={busy}
              className="text-field"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              aria-describedby="address-steps"
            />
            <p
              id="address-steps"
              className="mt-2 break-all text-sm leading-relaxed text-slate-600"
            >
              まず現在のアドレス（{registeredEmail}
              ）で承認し、次に新しいアドレスで変更を確定します。
            </p>
          </div>
        )}
        {/* 更新ボタン */}
        <div className="pt-4">
          <button
            type="submit"
            className="min-h-11 w-full md:w-52 rounded-lg bg-cyan-400 text-white text-sm sm:text-base font-semibold py-2 hover:bg-cyan-600 disabled:opacity-60"
            disabled={
              busy ||
              (changingEmail && (needsEmailUpdate || !currentPassword.trim()))
            }
          >
            {busy ? "更新中..." : changingEmail ? "承認メールを送信" : "更新"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default ProfileForm;
