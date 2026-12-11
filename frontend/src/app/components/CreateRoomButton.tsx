"use client";

import { useId, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { usePathname, useRouter } from "next/navigation";
import { Dialog } from "@headlessui/react";
import { LoaderCircle, MessagesSquare, Plus, X } from "lucide-react";
import { toast } from "@/lib/toastPopup";

export default function CreateRoomButton({
  variant = "default",
}: {
  variant?: "default" | "bottom";
}) {
  const titleId = useId();
  const { status } = useSession();
  const router = useRouter();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  const submitting = useRef(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting.current) return;
    if (!title.trim()) {
      toast.error("タイトルを入力してください");
      return;
    }
    submitting.current = true;
    setBusy(true);
    try {
      const res = await fetch("/api/bff/rooms", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ title: title.trim() }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => null);
        toast.error(
          data?.error
            ? `投稿に失敗しました: ${data.error}`
            : "投稿に失敗しました",
        );
        return;
      }
      setTitle("");
      setOpen(false);
      toast.success("投稿しました");
      if (pathname === "/") router.refresh();
      else router.push("/");
    } catch (error) {
      console.error(error);
      toast.error("通信エラーが発生しました");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className={
          variant === "bottom"
            ? "bottom-nav-item bottom-nav-create"
            : "button-primary create-room-button"
        }
        aria-label="ルーム作成"
        disabled={status === "loading"}
        onClick={() => {
          if (status !== "authenticated") {
            toast.error("投稿するにはログインが必要です");
            return;
          }
          setOpen(true);
        }}
      >
        {variant === "bottom" ? (
          <>
            <span className="bottom-create-icon">
              <Plus size={27} aria-hidden="true" />
            </span>
            <span>作成</span>
          </>
        ) : (
          <>
            <Plus size={21} aria-hidden="true" />
            ルーム作成
          </>
        )}
      </button>
      <Dialog
        open={open}
        onClose={() => {
          if (!busy) setOpen(false);
        }}
        className="fixed inset-0 z-50"
      >
        <div
          className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm"
          aria-hidden="true"
        />
        <div className="dialog-viewport">
          <Dialog.Panel className="dialog-card">
            <div className="mb-6 flex items-start justify-between gap-4">
              <div>
                <span className="dialog-icon">
                  <MessagesSquare size={24} aria-hidden="true" />
                </span>
                <Dialog.Title className="mt-4 text-xl font-bold text-slate-800">
                  新規投稿
                </Dialog.Title>
                <Dialog.Description className="mt-2 text-sm leading-relaxed text-slate-500">
                  話してみたいテーマで、新しいルームをつくりましょう。
                </Dialog.Description>
              </div>
              <button
                type="button"
                aria-label="閉じる"
                className="icon-button"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <form className="space-y-6" onSubmit={submit}>
              <div>
                <label
                  htmlFor={titleId}
                  className="mb-2 block text-sm font-bold text-slate-700"
                >
                  タイトル
                </label>
                <input
                  id={titleId}
                  autoFocus
                  type="text"
                  className="text-field"
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                  placeholder="どんなことを話しますか？"
                  disabled={busy}
                />
              </div>
              <div className="flex justify-end gap-3">
                <button
                  type="button"
                  className="button-secondary"
                  onClick={() => setOpen(false)}
                  disabled={busy}
                >
                  キャンセル
                </button>
                <button
                  type="submit"
                  className="button-primary"
                  disabled={busy}
                >
                  {busy ? (
                    <LoaderCircle
                      size={18}
                      className="animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Plus size={18} aria-hidden="true" />
                  )}
                  {busy ? "投稿中..." : "投稿する"}
                </button>
              </div>
            </form>
          </Dialog.Panel>
        </div>
      </Dialog>
    </>
  );
}
