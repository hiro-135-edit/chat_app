"use client";

import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Tooltip } from "@mantine/core";
import {
  ArrowRight,
  History,
  House,
  LogIn,
  MessagesSquare,
  Settings,
} from "lucide-react";
import BrandLogo from "./BrandLogo";
import UserAvatar from "./UserAvatar";
import NotificationLink from "./NotificationLink";
import SavedRoomsLink from "./SavedRoomsLink";
import ThemeToggle from "./ThemeToggle";

function SidebarHint({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <Tooltip
      label={label}
      position="right"
      withArrow
      openDelay={200}
      events={{ hover: true, focus: true, touch: true }}
    >
      <span className="sidebar-tooltip-target">{children}</span>
    </Tooltip>
  );
}

export default function Sidebar({
  onLoginClick,
}: {
  onLoginClick: () => void;
}) {
  const pathname = usePathname();
  const { data: session, status } = useSession();
  const authenticated = status === "authenticated";
  return (
    <div className="sidebar-content">
      <Link href="/" aria-label="ツナガル ホーム" className="sidebar-brand">
        <BrandLogo />
      </Link>
      <div
        className="sidebar-profile"
        title={session?.user?.name || "ゲストさん"}
      >
        <UserAvatar name={session?.user?.name} />
        <div className="sidebar-profile-copy min-w-0">
          <p className="truncate text-base font-bold text-slate-800">
            {status === "loading"
              ? "読み込み中…"
              : session?.user?.name || "ゲストさん"}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            {authenticated ? "ログイン中" : "ログインなしで閲覧できます"}
          </p>
        </div>
      </div>
      <nav className="sidebar-nav" aria-label="メインナビゲーション">
        <SidebarHint label="ホーム">
          <Link
            href="/"
            aria-label="ホーム"
            className={`sidebar-link ${pathname === "/" ? "is-active" : ""}`}
            aria-current={pathname === "/" ? "page" : undefined}
          >
            <House aria-hidden="true" />
            <span className="sidebar-label">ホーム</span>
          </Link>
        </SidebarHint>
        <SidebarHint label="ルーム">
          <Link
            href="/#rooms"
            aria-label="ルーム"
            className={`sidebar-link ${pathname.startsWith("/rooms/") ? "is-active" : ""}`}
          >
            <MessagesSquare aria-hidden="true" />
            <span className="sidebar-label">ルーム</span>
          </Link>
        </SidebarHint>
        <SidebarHint label="閲覧履歴">
          <Link
            href="/history"
            aria-label="閲覧履歴"
            className={`sidebar-link ${pathname === "/history" ? "is-active" : ""}`}
            aria-current={pathname === "/history" ? "page" : undefined}
          >
            <History aria-hidden="true" />
            <span className="sidebar-label">閲覧履歴</span>
          </Link>
        </SidebarHint>
        <SidebarHint label="保存済み">
          <SavedRoomsLink variant="sidebar" />
        </SidebarHint>
        <SidebarHint label="通知">
          <NotificationLink sidebar active={pathname === "/notifications"} />
        </SidebarHint>
        <SidebarHint
          label={authenticated ? "設定" : "設定（ログインが必要です）"}
        >
          {authenticated ? (
            <Link
              href="/profile"
              aria-label="設定"
              className={`sidebar-link ${pathname === "/profile" ? "is-active" : ""}`}
              aria-current={pathname === "/profile" ? "page" : undefined}
            >
              <Settings aria-hidden="true" />
              <span className="sidebar-label">設定</span>
            </Link>
          ) : (
            <button
              type="button"
              aria-label="設定"
              className="sidebar-link"
              onClick={onLoginClick}
              disabled={status === "loading"}
            >
              <Settings aria-hidden="true" />
              <span className="sidebar-label">設定</span>
            </button>
          )}
        </SidebarHint>
        <SidebarHint label="テーマ切り替え">
          <ThemeToggle sidebar />
        </SidebarHint>
      </nav>
      {!authenticated && (
        <SidebarHint label="ログイン / 新規登録">
          <button
            type="button"
            className="sidebar-login"
            aria-label="ログイン / 新規登録"
            onClick={onLoginClick}
            disabled={status === "loading"}
          >
            <LogIn size={20} aria-hidden="true" />
            <span className="sidebar-label">ログイン / 新規登録</span>
          </button>
        </SidebarHint>
      )}
      <Link href="/#rooms" className="sidebar-community">
        <span className="flex items-center justify-between gap-2 px-5 pt-6">
          <span className="text-lg font-bold leading-relaxed">
            みんなで話して
            <br />
            つながろう
          </span>
          <span className="community-arrow">
            <ArrowRight size={21} aria-hidden="true" />
          </span>
        </span>
        <Image
          src="/illustrations/community.svg"
          alt=""
          width={240}
          height={170}
          className="w-full"
        />
      </Link>
      <p className="sidebar-footnote">今日も、ここからつながろう。</p>
    </div>
  );
}
