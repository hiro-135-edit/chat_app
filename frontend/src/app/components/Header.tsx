"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { Bell, Bookmark } from "lucide-react";
import BrandLogo from "./BrandLogo";
import UserAvatar from "./UserAvatar";
import Sidebar from "./Sidebar";
import BottomNavigation from "./BottomNavigation";

export default function Header({ onLoginClick }: { onLoginClick: () => void }) {
  const pathname = usePathname();
  const router = useRouter();
  const { data: session, status } = useSession();
  const login = () => {
    if (pathname !== "/") router.push("/");
    onLoginClick();
  };

  return (
    <>
      <aside className="app-sidebar hidden md:block">
        <Sidebar onLoginClick={login} />
      </aside>
      <header
        className={`app-toolbar ${pathname === "/" ? "app-toolbar--home" : ""}`}
      >
        <Link
          href="/"
          aria-label="ツナガル ホーム"
          className="mobile-brand md:hidden"
        >
          <BrandLogo />
        </Link>
        <div className="toolbar-actions">
          <button
            type="button"
            className="icon-button toolbar-extra"
            aria-label="保存済み（準備中）"
            title="保存機能は準備中です"
            disabled
          >
            <Bookmark size={23} aria-hidden="true" />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label="通知（準備中）"
            title="通知機能は準備中です"
            disabled
          >
            <Bell size={23} aria-hidden="true" />
          </button>
          {status === "authenticated" ? (
            <Link
              href="/profile"
              aria-label={`${session?.user?.name || "プロフィール"}の設定`}
              className="toolbar-user"
            >
              <UserAvatar name={session?.user?.name} small />
            </Link>
          ) : (
            <button
              type="button"
              className="toolbar-user"
              aria-label="ログイン / 新規登録"
              title="ログイン / 新規登録"
              onClick={login}
              disabled={status === "loading"}
            >
              <UserAvatar small />
            </button>
          )}
        </div>
      </header>
      <BottomNavigation onLoginClick={login} />
    </>
  );
}
