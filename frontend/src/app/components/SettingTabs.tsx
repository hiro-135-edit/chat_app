"use client";

import { useState } from "react";
import { LogOut, ShieldCheck, UserRound } from "lucide-react";
import ProfileForm from "./ProfileForm";
import AuthPassword from "./AuthPassword";
import DeleteTab from "./DeleteTab";
import ThemeToggle from "./ThemeToggle";

type Props = { initialName: string; initialEmail: string; userId: string };
const tabs = [
  { key: "profile", label: "プロフィール", icon: UserRound },
  { key: "auth", label: "認証とパスワード", icon: ShieldCheck },
  { key: "delete", label: "ログアウトとアカウント削除", icon: LogOut },
] as const;

export default function SettingTabs({
  initialName,
  initialEmail,
  userId,
}: Props) {
  const [tab, setTab] = useState<"profile" | "auth" | "delete">("profile");
  return (
    <main id="main-content" className="settings-page">
      <aside className="settings-menu">
        <h2 className="mb-4 px-3 text-xs font-bold tracking-widest text-slate-400">
          アカウント設定
        </h2>
        <nav aria-label="アカウント設定">
          {tabs.map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              className="settings-tab"
              aria-pressed={tab === key}
              onClick={() => setTab(key)}
            >
              <Icon size={18} className="shrink-0" aria-hidden="true" />
              {label}
            </button>
          ))}
        </nav>
        <div className="mt-6">
          <ThemeToggle />
        </div>
      </aside>
      <section className="settings-body">
        <h1 className="mb-7 text-xl font-bold text-slate-800">
          {tabs.find((item) => item.key === tab)?.label}
        </h1>
        {tab === "profile" && (
          <ProfileForm
            initialName={initialName}
            initialEmail={initialEmail}
            userId={userId}
          />
        )}
        {tab === "auth" && <AuthPassword />}
        {tab === "delete" && <DeleteTab />}
      </section>
    </main>
  );
}
