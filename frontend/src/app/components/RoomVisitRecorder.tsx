"use client";
import { useEffect, useRef } from "react";
import { useSession } from "next-auth/react";
import { communityRequest } from "@/lib/community/api";
import { recordGuestVisit } from "@/lib/community/guestHistory";
import { toast } from "@/lib/toastPopup";

export default function RoomVisitRecorder({ roomId }: { roomId: number }) {
  const { data: session, status } = useSession();
  const recorded = useRef("");
  const owner =
    status === "authenticated" ? String(session?.userId ?? "") : "guest";
  useEffect(() => {
    if (status === "loading") return;
    const key = `${owner}:${roomId}`;
    if (recorded.current === key) return;
    recorded.current = key;
    if (status === "authenticated") {
      void communityRequest(`history/${roomId}`, { method: "PUT" }).catch(
        () => {
          recorded.current = "";
          toast.error("閲覧履歴を記録できませんでした。");
        },
      );
    } else {
      try {
        recordGuestVisit(roomId);
      } catch {
        toast.error("このブラウザに閲覧履歴を保存できませんでした。");
      }
    }
  }, [owner, roomId, status]);
  return null;
}
