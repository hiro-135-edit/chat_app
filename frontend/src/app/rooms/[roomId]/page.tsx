// /src/app/rooms/[id]/page.tsx
import type { RoomDetail } from "@/types/room";
import RoomChat from "../../components/RoomChat";
import { notFound } from "next/navigation";
import { fetchBackend } from "@/lib/bff/backend";
import RoomVisitRecorder from "../../components/RoomVisitRecorder";

// Next15以降ではparamsをPromise(awaitにしないといけない模様)
type Props = {
  params: Promise<{
    roomId: string; // URLパラメータは文字列で渡ってくる
  }>;
};

const fetchRoom = async (roomId: string): Promise<RoomDetail | null> => {
  const res = await fetchBackend(`/api/rooms/${roomId}`, {
    cache: "no-store",
  });

  // エラー時は null を返す（存在しないなど）
  if (!res.ok) return null;

  // 取得先が不正なJSONを返した場合も、従来どおり表示対象なしとして扱う。
  return res.json().catch(() => null);
  // {"id":1,"title":"テストルーム","created_at":"2025-12-05T10:00:00Z","user":{"id":5,"name":"山田太郎"}}
};

const RoomPage = async ({ params }: Props) => {
  // ここでparamsをawaitしてからidを取り出す
  const { roomId } = await params;

  // 閲覧は公開し、サーバーから共有トークン付きでRailsへ問い合わせる。
  const room = await fetchRoom(roomId);

  if (!room) {
    return notFound();
  }

  return (
    <main id="main-content" className="chat-page">
      <RoomVisitRecorder roomId={room.id} />
      <div className="h-full min-w-0" suppressHydrationWarning >
        <RoomChat roomId={room.id} roomTitle={room.title} roomTime={room.created_at_text} userName={room.user.name}/>
      </div>
    </main>
  );
};

export default RoomPage;

// <Link key={room.id} href={`/rooms/${room.id}`}> で設定した URL の [id] 部分が
// Next.js によって props.params に入り、ここで await してから使っている
