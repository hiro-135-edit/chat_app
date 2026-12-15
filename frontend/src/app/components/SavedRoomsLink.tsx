"use client";
import Link from "next/link";
import { Bookmark } from "lucide-react";
import { usePathname } from "next/navigation";
import { useSession } from "next-auth/react";
import { useCommunity } from "./CommunityProvider";

export default function SavedRoomsLink({
  variant,
}: {
  variant: "sidebar" | "toolbar" | "bottom";
}) {
  const pathname = usePathname();
  const { status } = useSession();
  const { requestLogin } = useCommunity();
  const active = pathname === "/saved";
  const className =
    variant === "sidebar"
      ? `sidebar-link ${active ? "is-active" : ""}`
      : variant === "bottom"
        ? "bottom-nav-item"
        : "icon-button toolbar-extra";
  const label = variant === "bottom" ? "保存" : "保存済み";
  const content = (
    <>
      <Bookmark size={variant === "bottom" ? 25 : 23} aria-hidden="true" />
      {variant !== "toolbar" && (
        <span className={variant === "sidebar" ? "sidebar-label" : undefined}>
          {label}
        </span>
      )}
    </>
  );
  return status === "authenticated" ? (
    <Link
      href="/saved"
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
      aria-label={label}
      disabled={status === "loading"}
      onClick={requestLogin}
    >
      {content}
    </button>
  );
}
