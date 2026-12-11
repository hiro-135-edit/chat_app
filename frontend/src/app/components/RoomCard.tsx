import Image from "next/image";
import Link from "next/link";
import {
  Bookmark,
  CalendarDays,
  ChevronRight,
  MessageCircle,
  UserRound,
} from "lucide-react";
import type { Room } from "@/types/room";
import RoomMenuButton from "./RoomMenuButton";

const decorations = [
  { image: "mountain", className: "room-art--0" },
  { image: "video_game", className: "room-art--1" },
  { image: "hot_beverage", className: "room-art--2" },
  { image: "open_book", className: "room-art--3" },
  { image: "headphone", className: "room-art--4" },
  { image: "speech_balloon", className: "room-art--5" },
];
const dateFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

type Props = { room: Room; canDelete: boolean; onDelete: () => void };

export default function RoomCard({ room, canDelete, onDelete }: Props) {
  // APIにカテゴリーがないため、画像は分類を表さない装飾としてのみ使います。
  const decoration = decorations[Math.abs(room.id) % decorations.length];
  return (
    <article
      className={`room-card ${canDelete ? "room-card--owned" : ""}`}
      aria-labelledby={`room-title-${room.id}`}
    >
      <div className={`room-art ${decoration.className}`}>
        <Image
          src={`/emoji/${decoration.image}.svg`}
          alt=""
          width={64}
          height={64}
        />
      </div>
      <div className="room-card-content">
        <h3 id={`room-title-${room.id}`} className="room-title">
          {room.title}
        </h3>
        <div className="room-metadata">
          <span className="min-w-0">
            <UserRound size={15} aria-hidden="true" />
            <span className="truncate">作成者: {room.user.name}</span>
          </span>
          <span>
            <CalendarDays size={15} aria-hidden="true" />
            <time dateTime={room.created_at}>
              {dateFormatter.format(new Date(room.created_at))}
            </time>
          </span>
        </div>
        <div className="room-card-footer">
          <span className="category-tag" title="カテゴリー設定機能は準備中です">
            # カテゴリー未設定
          </span>
          <Link
            href={`/rooms/${room.id}`}
            className="room-enter"
            aria-label={`${room.title}のルームを見る`}
          >
            ルームを見る
            <ChevronRight size={17} aria-hidden="true" />
          </Link>
        </div>
      </div>
      <div className="room-card-actions">
        <span
          className="message-count"
          aria-label="メッセージ件数は未対応"
          title="メッセージ件数の表示は準備中です"
        >
          <MessageCircle size={17} aria-hidden="true" />
          <span aria-hidden="true">—</span>
        </span>
        <button
          type="button"
          disabled
          className="card-save"
          aria-label="ルームを保存（準備中）"
          title="保存機能は準備中です"
        >
          <Bookmark size={19} aria-hidden="true" />
        </button>
        {canDelete && <RoomMenuButton onClick={onDelete} />}
      </div>
    </article>
  );
}
