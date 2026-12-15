"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { Bell, CheckCheck, LoaderCircle, RefreshCw } from "lucide-react";
import { communityRequest } from "@/lib/community/api";
import { useCommunity } from "./CommunityProvider";

type Notification = {
  id: number;
  room_id: number;
  room_title: string;
  actor_name: string;
  message_preview: string;
  created_at: string;
  read_at: string | null;
};
type Page = {
  notifications: Notification[];
  unread_count: number;
  next_cursor: number | null;
};
const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "short",
});

export default function NotificationList() {
  const { data: session, status } = useSession();
  const { requestLogin, updateUnreadCount } = useCommunity();
  const owner = status === "authenticated" ? String(session?.userId ?? "") : "";
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [state, setState] = useState({
    owner: "",
    items: [] as Notification[],
    cursor: null as number | null,
    loading: true,
    error: "",
  });
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const sequence = useRef(0);
  const load = useCallback(
    async (cursor?: number) => {
      if (!owner) return;
      const request = ++sequence.current;
      setState((previous) => ({
        ...previous,
        owner,
        loading: true,
        error: "",
      }));
      try {
        const data = await communityRequest<Page>(
          `notifications${cursor ? `?before=${cursor}` : ""}`,
        );
        if (ownerRef.current === owner && request === sequence.current) {
          setState((previous) => ({
            owner,
            items: cursor
              ? [
                  ...new Map(
                    [...previous.items, ...data.notifications].map((item) => [
                      item.id,
                      item,
                    ]),
                  ).values(),
                ]
              : data.notifications,
            cursor: data.next_cursor,
            loading: false,
            error: "",
          }));
          updateUnreadCount(data.unread_count);
        }
      } catch (error) {
        if (ownerRef.current === owner && request === sequence.current)
          setState((previous) => ({
            ...previous,
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "通知を取得できませんでした。",
          }));
      }
    },
    [owner, updateUnreadCount],
  );
  const invalidateRequests = useCallback(() => {
    ++sequence.current;
  }, []);
  useEffect(() => {
    setState({ owner, items: [], cursor: null, loading: true, error: "" });
    if (status === "unauthenticated") requestLogin();
    if (owner) void load();
    return invalidateRequests;
  }, [owner, status, load, requestLogin, invalidateRequests]);

  const mark = async (item?: Notification) => {
    if (pending.current || state.loading) return;
    pending.current = true;
    setBusy(true);
    try {
      const data = await communityRequest<{
        read_at: string | null;
        unread_count: number;
      }>(item ? `notifications/${item.id}` : "notifications/read_all", {
        method: "PATCH",
        ...(item ? { body: JSON.stringify({ read: !item.read_at }) } : {}),
      });
      if (ownerRef.current === owner) {
        setState((previous) => ({
          ...previous,
          error: "",
          items: previous.items.map((row) =>
            !item || row.id === item.id
              ? {
                  ...row,
                  read_at: item ? data.read_at : row.read_at || data.read_at,
                }
              : row,
          ),
        }));
        updateUnreadCount(data.unread_count);
      }
    } catch (error) {
      if (ownerRef.current === owner)
        setState((previous) => ({
          ...previous,
          error:
            error instanceof Error
              ? error.message
              : "既読状態を更新できませんでした。",
        }));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const items = owner === state.owner ? state.items : [];
  const loading =
    status === "loading" ||
    (!!owner && (state.owner !== owner || state.loading));
  return (
    <main id="main-content" className="collection-page">
      <div className="collection-heading">
        <h1>
          <Bell size={25} aria-hidden="true" />
          通知
        </h1>
        {owner && (
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="button-secondary"
              disabled={loading || busy}
              onClick={() => void load()}
            >
              <RefreshCw size={17} aria-hidden="true" />
              更新
            </button>
            <button
              type="button"
              className="button-secondary"
              disabled={loading || busy}
              onClick={() => void mark()}
            >
              <CheckCheck size={17} aria-hidden="true" />
              すべて既読にする
            </button>
          </div>
        )}
      </div>
      <p className="collection-description">
        自分が作成したルームへの新しいメッセージをお知らせします。
      </p>
      {status === "unauthenticated" ? (
        <div className="rooms-empty">
          <p>通知を見るにはログインしてください。</p>
          <button
            type="button"
            className="button-primary mt-4"
            onClick={requestLogin}
          >
            ログイン
          </button>
        </div>
      ) : (
        <>
          {loading && (
            <p className="collection-status" role="status">
              <LoaderCircle
                size={20}
                className="animate-spin"
                aria-hidden="true"
              />
              読み込み中…
            </p>
          )}
          {state.error && (
            <div className="collection-error" role="alert">
              {state.error}
              <button
                type="button"
                className="button-secondary"
                disabled={busy}
                onClick={() => void load()}
              >
                再試行
              </button>
            </div>
          )}
          <ul className="notification-list">
            {items.map((item) => (
              <li
                key={item.id}
                className={`notification-card ${!item.read_at ? "is-unread" : ""}`}
              >
                <Link
                  href={`/rooms/${item.room_id}`}
                  className="notification-content"
                  onClick={() => {
                    if (!item.read_at) void mark(item);
                  }}
                >
                  <span className="notification-state">
                    {item.read_at ? "既読" : "未読"}
                  </span>
                  <h2>{item.room_title}</h2>
                  <p>{item.actor_name}さんがメッセージを投稿しました。</p>
                  <p className="notification-preview">{item.message_preview}</p>
                  <time dateTime={item.created_at}>
                    {date.format(new Date(item.created_at))}
                  </time>
                </Link>
                <button
                  type="button"
                  className="button-secondary"
                  aria-label={`${item.room_title}の通知を${item.read_at ? "未読" : "既読"}にする`}
                  disabled={busy || loading}
                  onClick={() => void mark(item)}
                >
                  {item.read_at ? "未読にする" : "既読にする"}
                </button>
              </li>
            ))}
          </ul>
          {!loading && !state.error && items.length === 0 && (
            <div className="rooms-empty">
              <Bell size={36} aria-hidden="true" />
              <h2>通知はまだありません</h2>
            </div>
          )}
          {state.cursor && (
            <button
              type="button"
              className="button-secondary mt-6"
              disabled={loading || busy}
              onClick={() => void load(state.cursor!)}
            >
              さらに読み込む
            </button>
          )}
        </>
      )}
    </main>
  );
}
