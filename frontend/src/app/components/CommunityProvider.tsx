"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useSession } from "next-auth/react";
import { communityRequest, CommunityApiError } from "@/lib/community/api";
import { toast } from "@/lib/toastPopup";

type CommunityState = {
  requestLogin: () => void;
  bookmarkIds: number[];
  bookmarksLoading: boolean;
  bookmarkError: string | null;
  bookmarkBusy: ReadonlySet<number>;
  reloadBookmarks: () => Promise<void>;
  toggleBookmark: (roomId: number) => Promise<void>;
  unreadCount: number | null;
  notificationError: string | null;
  refreshUnread: () => Promise<void>;
  updateUnreadCount: (count: number) => void;
};
const CommunityContext = createContext<CommunityState | null>(null);

export function CommunityProvider({
  children,
  onLoginRequired,
}: {
  children: ReactNode;
  onLoginRequired: () => void;
}) {
  const { data: session, status } = useSession();
  const owner = status === "authenticated" ? String(session?.userId ?? "") : "";
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [bookmarks, setBookmarks] = useState({
    owner: "",
    ids: [] as number[],
    loaded: false,
    error: null as string | null,
  });
  const [unread, setUnread] = useState({
    owner: "",
    count: null as number | null,
    error: null as string | null,
  });
  const [busy, setBusy] = useState<ReadonlySet<number>>(new Set());
  const pending = useRef(new Set<number>());
  const bookmarkSequence = useRef(0);
  const unreadSequence = useRef(0);
  const lastUnreadFetch = useRef(0);
  const updateUnreadCount = useCallback(
    (count: number) => {
      if (owner && ownerRef.current === owner) {
        ++unreadSequence.current;
        setUnread({ owner, count, error: null });
      }
    },
    [owner],
  );

  const reloadBookmarks = useCallback(async () => {
    if (!owner) return;
    const sequence = ++bookmarkSequence.current;
    try {
      const data = await communityRequest<{ room_ids: number[] }>(
        "bookmarks/ids",
      );
      if (ownerRef.current === owner && sequence === bookmarkSequence.current)
        setBookmarks({ owner, ids: data.room_ids, loaded: true, error: null });
    } catch (error) {
      if (ownerRef.current === owner && sequence === bookmarkSequence.current)
        setBookmarks((previous) => ({
          ...previous,
          owner,
          loaded: false,
          error:
            error instanceof Error
              ? error.message
              : "保存状態を取得できませんでした。",
        }));
    }
  }, [owner]);

  const refreshUnread = useCallback(async () => {
    if (!owner) return;
    const sequence = ++unreadSequence.current;
    lastUnreadFetch.current = Date.now();
    try {
      const data = await communityRequest<{ unread_count: number }>(
        "notifications/unread_count",
      );
      if (ownerRef.current === owner && sequence === unreadSequence.current)
        setUnread({ owner, count: data.unread_count, error: null });
    } catch (error) {
      if (ownerRef.current === owner && sequence === unreadSequence.current)
        setUnread((previous) => ({
          ...previous,
          owner,
          error:
            error instanceof Error
              ? error.message
              : "通知を取得できませんでした。",
        }));
    }
  }, [owner]);

  const invalidateRequests = useCallback(() => {
    ++bookmarkSequence.current;
    ++unreadSequence.current;
  }, []);

  useEffect(() => {
    pending.current.clear();
    setBusy(new Set());
    setBookmarks({ owner, ids: [], loaded: false, error: null });
    setUnread({ owner, count: null, error: null });
    if (!owner) return;
    void reloadBookmarks();
    void refreshUnread();
    const refreshWhenVisible = () => {
      if (
        document.visibilityState === "visible" &&
        Date.now() - lastUnreadFetch.current >= 5000
      )
        void refreshUnread();
    };
    const interval = window.setInterval(refreshWhenVisible, 30000);
    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      invalidateRequests();
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [owner, reloadBookmarks, refreshUnread, invalidateRequests]);

  const toggleBookmark = useCallback(
    async (roomId: number) => {
      if (!owner) {
        onLoginRequired();
        return;
      }
      if (!bookmarks.loaded || bookmarks.owner !== owner) {
        await reloadBookmarks();
        return;
      }
      if (pending.current.has(roomId)) return;
      pending.current.add(roomId);
      setBusy(new Set(pending.current));
      const saved = bookmarks.ids.includes(roomId);
      // 読み込み中の古い応答で、直後の保存操作を巻き戻さないようにします。
      ++bookmarkSequence.current;
      try {
        await communityRequest(`bookmarks/${roomId}`, {
          method: saved ? "DELETE" : "PUT",
        });
        if (ownerRef.current === owner)
          setBookmarks((previous) => ({
            ...previous,
            ids: saved
              ? previous.ids.filter((id) => id !== roomId)
              : [...new Set([...previous.ids, roomId])],
          }));
      } catch (error) {
        if (ownerRef.current === owner) {
          if (error instanceof CommunityApiError && error.status === 401)
            onLoginRequired();
          toast.error(
            error instanceof Error
              ? error.message
              : "保存状態を更新できませんでした。",
          );
        }
      } finally {
        if (ownerRef.current === owner) {
          pending.current.delete(roomId);
          setBusy(new Set(pending.current));
        }
      }
    },
    [owner, bookmarks, onLoginRequired, reloadBookmarks],
  );

  const value = useMemo<CommunityState>(
    () => ({
      requestLogin: onLoginRequired,
      bookmarkIds: bookmarks.owner === owner && owner ? bookmarks.ids : [],
      bookmarksLoading:
        status === "loading" ||
        (!!owner &&
          (bookmarks.owner !== owner ||
            (!bookmarks.loaded && !bookmarks.error))),
      bookmarkError: bookmarks.owner === owner ? bookmarks.error : null,
      bookmarkBusy: bookmarks.owner === owner ? busy : new Set(),
      reloadBookmarks,
      toggleBookmark,
      unreadCount: unread.owner === owner && owner ? unread.count : null,
      notificationError: unread.owner === owner ? unread.error : null,
      refreshUnread,
      updateUnreadCount,
    }),
    [
      onLoginRequired,
      bookmarks,
      owner,
      status,
      busy,
      reloadBookmarks,
      toggleBookmark,
      unread,
      refreshUnread,
      updateUnreadCount,
    ],
  );
  return (
    <CommunityContext.Provider value={value}>
      {children}
    </CommunityContext.Provider>
  );
}

export function useCommunity() {
  const context = useContext(CommunityContext);
  if (!context) throw new Error("CommunityProvider is required");
  return context;
}
