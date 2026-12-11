"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { Bookmark, House, Search, UserRound } from "lucide-react";
import CreateRoomButton from "./CreateRoomButton";

type Props = { onLoginClick: () => void };

export default function BottomNavigation({ onLoginClick }: Props) {
  const pathname = usePathname();
  const { status } = useSession();

  return (
    <nav
      className="bottom-navigation md:hidden"
      aria-label="ボトムナビゲーション"
    >
      <Link
        href="/"
        className="bottom-nav-item"
        aria-current={pathname === "/" ? "page" : undefined}
      >
        <House size={25} aria-hidden="true" />
        <span>ホーム</span>
      </Link>
      <Link
        href="/#room-search"
        className="bottom-nav-item"
        onClick={(event) => {
          const input = document.getElementById("room-search");
          if (pathname === "/" && input) {
            event.preventDefault();
            input.focus({ preventScroll: true });
            input.scrollIntoView({ block: "center" });
          }
        }}
      >
        <Search size={25} aria-hidden="true" />
        <span>検索</span>
      </Link>
      <CreateRoomButton variant="bottom" />
      <button
        type="button"
        className="bottom-nav-item"
        aria-label="保存（準備中）"
        title="保存機能は準備中です"
        disabled
      >
        <Bookmark size={25} aria-hidden="true" />
        <span>
          保存<span className="sr-only">（準備中）</span>
        </span>
      </button>
      {status === "authenticated" ? (
        <Link
          href="/profile"
          className="bottom-nav-item"
          aria-current={pathname === "/profile" ? "page" : undefined}
        >
          <UserRound size={25} aria-hidden="true" />
          <span>設定</span>
        </Link>
      ) : (
        <button
          type="button"
          className="bottom-nav-item"
          disabled={status === "loading"}
          onClick={onLoginClick}
        >
          <UserRound size={25} aria-hidden="true" />
          <span>設定</span>
        </button>
      )}
    </nav>
  );
}
