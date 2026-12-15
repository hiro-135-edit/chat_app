"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import {
  Bookmark,
  History,
  LoaderCircle,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { Room } from "@/types/room";
import { communityRequest } from "@/lib/community/api";
import {
  HISTORY_EVENT,
  HISTORY_KEY,
  readGuestHistory,
  removeGuestVisits,
} from "@/lib/community/guestHistory";
import { useCommunity } from "./CommunityProvider";
import RoomCard from "./RoomCard";
import ConfirmPopup from "./ConfirmPopup";

type VisitRoom = Room & { last_viewed_at?: string };
const date = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  dateStyle: "short",
  timeStyle: "short",
});

export default function RoomLibrary({
  kind,
  embedded = false,
  query = "",
}: {
  kind: "bookmarks" | "history";
  embedded?: boolean;
  query?: string;
}) {
  const { data: session, status } = useSession();
  const { requestLogin, bookmarkIds, bookmarksLoading, bookmarkError } =
    useCommunity();
  const owner =
    status === "authenticated" ? String(session?.userId ?? "") : "guest";
  const ownerRef = useRef(owner);
  ownerRef.current = owner;
  const [state, setState] = useState({
    owner: "",
    items: [] as VisitRoom[],
    loading: true,
    error: "",
  });
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const guestRooms = useRef<Room[] | null>(null);
  const reload = useCallback(() => {
    guestRooms.current = null;
    setRevision((value) => value + 1);
  }, []);
  const guest = status === "unauthenticated";
  const blocked = guest && kind === "bookmarks";

  useEffect(() => {
    if (blocked) requestLogin();
  }, [blocked, requestLogin]);
  useEffect(() => {
    if (status === "loading" || blocked) return;
    let active = true;
    let sequence = 0;
    setConfirmClear(false);
    const controller = new AbortController();
    setState({ owner, items: [], loading: true, error: "" });
    const load = async () => {
      const request = ++sequence;
      try {
        let items: VisitRoom[];
        if (guest) {
          const visits = readGuestHistory();
          if (visits.length && !guestRooms.current) {
            const response = await fetch("/api/bff/rooms", {
              signal: controller.signal,
              cache: "no-store",
            });
            if (!response.ok) throw new Error("ルームを取得できませんでした。");
            guestRooms.current = (await response.json()) as Room[];
          }
          const rooms = new Map(
            (guestRooms.current ?? []).map((room) => [room.id, room]),
          );
          items = visits.flatMap((visit) => {
            const room = rooms.get(visit.room_id);
            return room
              ? [{ ...room, last_viewed_at: visit.last_viewed_at }]
              : [];
          });
        } else
          items = await communityRequest<VisitRoom[]>(kind, {
            signal: controller.signal,
          });
        if (active && request === sequence)
          setState({ owner, items, loading: false, error: "" });
      } catch (error) {
        if (active && request === sequence)
          setState({
            owner,
            items: [],
            loading: false,
            error:
              error instanceof Error
                ? error.message
                : "一覧を取得できませんでした。",
          });
      }
    };
    void load();
    const onStorage = (event: StorageEvent) => {
      if (event.key === HISTORY_KEY || event.key === null) void load();
    };
    if (guest) {
      window.addEventListener(HISTORY_EVENT, load);
      window.addEventListener("storage", onStorage);
    }
    return () => {
      active = false;
      controller.abort();
      window.removeEventListener(HISTORY_EVENT, load);
      window.removeEventListener("storage", onStorage);
    };
  }, [kind, owner, guest, status, blocked, revision]);

  const remove = async (roomId?: number) => {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    try {
      if (guest) removeGuestVisits(roomId);
      else
        await communityRequest(
          `history${roomId === undefined ? "" : `/${roomId}`}`,
          { method: "DELETE" },
        );
      if (ownerRef.current === owner) {
        setState((previous) => ({
          ...previous,
          error: "",
          items:
            roomId === undefined
              ? []
              : previous.items.filter((room) => room.id !== roomId),
        }));
        setConfirmClear(false);
      }
    } catch (error) {
      if (ownerRef.current === owner)
        setState((previous) => ({
          ...previous,
          error:
            error instanceof Error
              ? error.message
              : "履歴を削除できませんでした。",
        }));
    } finally {
      pending.current = false;
      setBusy(false);
    }
  };
  const loading =
    status === "loading" ||
    (!blocked && (state.owner !== owner || state.loading));
  const items =
    state.owner === owner
      ? state.items.filter(
          (room) =>
            room.title
              .toLocaleLowerCase("ja")
              .includes(query.trim().toLocaleLowerCase("ja")) &&
            (kind !== "bookmarks" ||
              bookmarksLoading ||
              bookmarkError ||
              bookmarkIds.includes(room.id)),
        )
      : [];
  const title = kind === "bookmarks" ? "保存済み" : "閲覧履歴";
  const Icon = kind === "bookmarks" ? Bookmark : History;
  const Tag = embedded ? "section" : "main";
  const Heading = embedded ? "h2" : "h1";
  return (
    <Tag
      id={embedded ? undefined : "main-content"}
      className={embedded ? "library-section" : "collection-page"}
      aria-labelledby={embedded ? "rooms-heading" : "library-heading"}
    >
      <div className="collection-heading">
        <Heading id={embedded ? "rooms-heading" : "library-heading"}>
          <Icon size={25} aria-hidden="true" />
          {title}
        </Heading>
        <div className="flex flex-wrap gap-2">
          {!blocked && (
            <button
              type="button"
              className="button-secondary"
              onClick={reload}
              disabled={loading || busy}
            >
              <RefreshCw size={17} aria-hidden="true" />
              更新
            </button>
          )}
          {kind === "history" && (items.length > 0 || state.error) && (
            <button
              type="button"
              className="button-secondary"
              disabled={busy || loading}
              onClick={() => setConfirmClear(true)}
            >
              <Trash2 size={17} aria-hidden="true" />
              すべて削除
            </button>
          )}
        </div>
      </div>
      {kind === "history" && (
        <p className="collection-description">
          最終閲覧日時が新しい順に表示しています。
          {guest && "未ログインの履歴は、このブラウザに保存されます。"}
        </p>
      )}
      {blocked ? (
        <div className="rooms-empty">
          <p>保存したルームを見るにはログインしてください。</p>
          <button className="button-primary mt-4" onClick={requestLogin}>
            ログイン
          </button>
        </div>
      ) : loading ? (
        <p className="collection-status" role="status">
          <LoaderCircle className="animate-spin" size={20} aria-hidden="true" />
          読み込み中…
        </p>
      ) : (
        <>
          {state.error && (
            <div className="collection-error" role="alert">
              {state.error}
              <button
                type="button"
                className="button-secondary"
                onClick={reload}
              >
                再試行
              </button>
            </div>
          )}
          {items.length ? (
            <div className="room-grid">
              {items.map((room) => (
                <div key={room.id} className="min-w-0">
                  <RoomCard room={room} canDelete={false} onDelete={() => {}} />
                  {kind === "history" && (
                    <div className="history-actions">
                      <span>
                        最終閲覧:{" "}
                        {room.last_viewed_at &&
                          date.format(new Date(room.last_viewed_at))}
                      </span>
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`${room.title}の履歴を削除`}
                        disabled={busy}
                        onClick={() => void remove(room.id)}
                      >
                        <Trash2 size={17} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            !state.error && (
              <div className="rooms-empty">
                <Icon size={36} aria-hidden="true" />
                <h2>
                  {query.trim()
                    ? "ルームが見つかりませんでした"
                    : kind === "bookmarks"
                      ? "保存したルームはまだありません"
                      : "閲覧履歴はまだありません"}
                </h2>
                <p>
                  {query.trim()
                    ? "別のキーワードで検索してみてください。"
                    : kind === "bookmarks"
                      ? "ルームカードのブックマークから保存できます。"
                      : "ルームを開くと、ここに履歴が表示されます。"}
                </p>
              </div>
            )
          )}
        </>
      )}
      <ConfirmPopup
        open={confirmClear}
        title="閲覧履歴をすべて削除しますか？"
        description="閲覧履歴のみを削除します。ルームやメッセージは削除されません。"
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirmClear(false);
        }}
        onConfirm={() => void remove()}
      />
    </Tag>
  );
}
