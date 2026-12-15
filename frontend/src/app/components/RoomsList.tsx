"use client";

import type { Room } from "@/types/room";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useState, useEffect, useMemo } from "react";
import {
  ChevronDown,
  History,
  Info,
  LayoutGrid,
  List,
  MessagesSquare,
  Search,
  SearchX,
  Sparkles,
  UserRound,
  X,
} from "lucide-react";
import RoomCard from "./RoomCard";
import RoomLibrary from "./RoomLibrary";
import CreateRoomButton from "./CreateRoomButton";
import ConfirmPopup from "./ConfirmPopup";
import { toast } from "@/lib/toastPopup";

type Props = { rooms: Room[] };
type Sort = "newest" | "oldest" | "title";

const RoomsList = ({ rooms }: Props) => {
  const { data: session, status } = useSession();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [list, setList] = useState<Room[]>(rooms);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<"all" | "mine" | "history">("all");
  const [sort, setSort] = useState<Sort>("newest");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [confirmRoom, setConfirmRoom] = useState<Room | null>(null);
  const [busy, setBusy] = useState(false);
  const myUserId = status === "authenticated" ? session?.userId : undefined;

  useEffect(() => {
    setMounted(true);
    const focusSearch = () => {
      if (window.location.hash === "#room-search") {
        document.getElementById("room-search")?.focus({ preventScroll: true });
      }
    };
    focusSearch();
    window.addEventListener("hashchange", focusSearch);
    return () => window.removeEventListener("hashchange", focusSearch);
  }, []);
  useEffect(() => {
    setList(rooms);
  }, [rooms]);
  useEffect(() => {
    if (!myUserId)
      setFilter((previous) => (previous === "mine" ? "all" : previous));
  }, [myUserId]);

  const visibleRooms = useMemo(() => {
    const term = query.trim().toLocaleLowerCase("ja");
    return list
      .filter(
        (room) =>
          (!term || room.title.toLocaleLowerCase("ja").includes(term)) &&
          (filter !== "mine" || String(room.user_id) === String(myUserId)),
      )
      .sort((a, b) =>
        sort === "title"
          ? a.title.localeCompare(b.title, "ja")
          : (sort === "newest" ? -1 : 1) *
              (Date.parse(a.created_at) - Date.parse(b.created_at)) ||
            b.id - a.id,
      );
  }, [list, query, filter, myUserId, sort]);

  const onDelete = async () => {
    if (!confirmRoom || busy) return;
    setBusy(true);
    try {
      const res = await fetch(`/api/bff/rooms/${confirmRoom.id}`, {
        method: "DELETE",
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        toast.error(data?.error ?? "削除に失敗しました");
        return;
      }
      setList((previous) =>
        previous.filter((room) => room.id !== confirmRoom.id),
      );
      setConfirmRoom(null);
      router.refresh();
      toast.success("削除しました");
    } catch (error) {
      console.error(error);
      toast.error("通信エラーが発生しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      id="rooms"
      className="room-directory"
      aria-labelledby="rooms-heading"
    >
      <div className="room-discovery">
        <div className="room-search">
          <Search size={22} aria-hidden="true" />
          <label htmlFor="room-search" className="sr-only">
            ルームを検索
          </label>
          <input
            id="room-search"
            type="search"
            placeholder="ルームを検索（例：ゲーム、雑談、勉強 など）"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
          {query && (
            <button
              type="button"
              aria-label="検索をクリア"
              onClick={() => setQuery("")}
            >
              <X size={17} aria-hidden="true" />
            </button>
          )}
        </div>
        <div
          className="room-filters"
          role="group"
          aria-label="ルームの絞り込み"
        >
          <button
            type="button"
            aria-pressed={filter === "all"}
            className="filter-button"
            onClick={() => {
              setFilter("all");
              setSort("newest");
            }}
          >
            <Sparkles size={18} aria-hidden="true" />
            新着
          </button>
          <button
            type="button"
            aria-pressed={filter === "history"}
            className="filter-button"
            onClick={() => setFilter("history")}
          >
            <History size={18} aria-hidden="true" />
            閲覧履歴
          </button>
          <button
            type="button"
            aria-pressed={filter === "mine"}
            disabled={!myUserId}
            title={!myUserId ? "ログインすると利用できます" : undefined}
            className="filter-button"
            onClick={() => setFilter("mine")}
          >
            <UserRound size={18} aria-hidden="true" />
            自分のルーム
          </button>
        </div>
        <div className="directory-create hidden md:block">
          <CreateRoomButton />
        </div>
      </div>
      {filter === "history" ? (
        <RoomLibrary kind="history" embedded query={query} />
      ) : (
        <>
          <div className="room-list-toolbar">
            <div className="room-list-heading">
              <MessagesSquare size={26} aria-hidden="true" />
              <h2 id="rooms-heading">
                {filter === "mine" ? "自分のルーム" : "ルーム一覧"}
              </h2>
              <span className="room-total" role="status">
                {query.trim()
                  ? `${visibleRooms.length} / ${list.length} 件`
                  : `全 ${visibleRooms.length} 件`}
              </span>
            </div>
            <div className="room-display-options">
              <label className="room-sort" htmlFor="room-sort">
                <span>並び替え</span>
                <span className="sort-select">
                  <select
                    id="room-sort"
                    value={sort}
                    onChange={(event) => setSort(event.target.value as Sort)}
                  >
                    <option value="newest">新着順</option>
                    <option value="oldest">古い順</option>
                    <option value="title">名前順</option>
                  </select>
                  <ChevronDown size={16} aria-hidden="true" />
                </span>
              </label>
              <div className="view-switch" role="group" aria-label="表示形式">
                <button
                  type="button"
                  aria-label="グリッド表示"
                  aria-pressed={view === "grid"}
                  onClick={() => setView("grid")}
                >
                  <LayoutGrid size={21} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  aria-label="リスト表示"
                  aria-pressed={view === "list"}
                  onClick={() => setView("list")}
                >
                  <List size={23} aria-hidden="true" />
                </button>
              </div>
            </div>
          </div>
          {visibleRooms.length ? (
            <div
              className={`room-grid ${view === "list" ? "room-grid--list" : ""}`}
            >
              {visibleRooms.map((room) => (
                <RoomCard
                  key={room.id}
                  room={room}
                  canDelete={
                    mounted &&
                    !!myUserId &&
                    String(myUserId) === String(room.user_id)
                  }
                  onDelete={() => setConfirmRoom(room)}
                />
              ))}
            </div>
          ) : (
            <div className="rooms-empty">
              {query ? (
                <SearchX size={36} aria-hidden="true" />
              ) : (
                <MessagesSquare size={36} aria-hidden="true" />
              )}
              <h3>
                {query
                  ? "ルームが見つかりませんでした"
                  : filter === "mine"
                    ? "作成したルームはまだありません"
                    : "まだルームがありません"}
              </h3>
              <p>
                {query
                  ? "別のキーワードで検索してみてください。"
                  : "「ルーム作成」から、最初の会話をはじめましょう。"}
              </p>
              {query && (
                <button
                  type="button"
                  className="button-secondary mt-4"
                  onClick={() => setQuery("")}
                >
                  検索条件をクリア
                </button>
              )}
            </div>
          )}
          <p className="feature-note">
            <Info size={15} aria-hidden="true" />
            カテゴリー・メッセージ件数は準備中です。カードのイラストは装飾です。
          </p>
        </>
      )}
      <ConfirmPopup
        open={!!confirmRoom}
        title="ルームを削除しますか？"
        busy={busy}
        onCancel={() => {
          if (!busy) setConfirmRoom(null);
        }}
        onConfirm={onDelete}
      />
    </section>
  );
};
export default RoomsList;
