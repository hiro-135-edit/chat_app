"use client";
import Link from "next/link";
import { Bell } from "lucide-react";
import { useSession } from "next-auth/react";
import { useCommunity } from "./CommunityProvider";

export default function NotificationLink({
  sidebar = false,
  active = false,
}: {
  sidebar?: boolean;
  active?: boolean;
}) {
  const { status } = useSession();
  const { unreadCount, notificationError, requestLogin } = useCommunity();
  const label = `通知${unreadCount ? `（未読${unreadCount}件）` : ""}`;
  const className = sidebar
    ? `sidebar-link notification-link ${active ? "is-active" : ""}`
    : "icon-button notification-link";
  const content = (
    <>
      <Bell size={23} aria-hidden="true" />
      {sidebar && <span className="sidebar-label">通知</span>}
      {unreadCount !== null && unreadCount > 0 && (
        <span className="notification-badge" aria-hidden="true">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
      {notificationError && (
        <span className="notification-error-dot" title={notificationError} />
      )}
    </>
  );
  return status === "authenticated" ? (
    <Link
      href="/notifications"
      className={className}
      aria-label={label}
      aria-current={active ? "page" : undefined}
    >
      {content}
    </Link>
  ) : (
    <button
      type="button"
      className={className}
      aria-label="通知"
      disabled={status === "loading"}
      onClick={requestLogin}
    >
      {content}
    </button>
  );
}
