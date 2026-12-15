"use client";
import { Bookmark, LoaderCircle, RefreshCw } from "lucide-react";
import { useCommunity } from "./CommunityProvider";

export default function BookmarkButton({ roomId }: { roomId: number }) {
  const {
    bookmarkIds,
    bookmarksLoading,
    bookmarkError,
    bookmarkBusy,
    toggleBookmark,
    reloadBookmarks,
  } = useCommunity();
  const saved = bookmarkIds.includes(roomId);
  const busy = bookmarkBusy.has(roomId);
  const label = bookmarkError
    ? "保存状態を再取得"
    : saved
      ? "ルームの保存を解除"
      : "ルームを保存";
  return (
    <button
      type="button"
      className={`card-save ${saved ? "is-saved" : ""}`}
      aria-label={label}
      title={label}
      aria-pressed={saved}
      disabled={bookmarksLoading || busy}
      onClick={() =>
        void (bookmarkError ? reloadBookmarks() : toggleBookmark(roomId))
      }
    >
      {busy ? (
        <LoaderCircle size={19} className="animate-spin" aria-hidden="true" />
      ) : bookmarkError ? (
        <RefreshCw size={19} aria-hidden="true" />
      ) : (
        <Bookmark
          size={19}
          fill={saved ? "currentColor" : "none"}
          aria-hidden="true"
        />
      )}
    </button>
  );
}
