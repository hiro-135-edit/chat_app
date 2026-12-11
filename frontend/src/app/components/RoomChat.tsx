"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  LockKeyhole,
  MessagesSquare,
  Pencil,
  Send,
  Trash2,
} from "lucide-react";
import { useRoomMessages, type Message } from "@/hooks/useRoomMessages";

type RoomChatProps = {
  roomId: number;
  roomTitle: string;
  roomTime: string;
  userName: string;
};

type MenuState = {
  messageId: number;
  x: number;
  y: number;
} | null;

const jstFormatter = new Intl.DateTimeFormat("ja-JP", {
  timeZone: "Asia/Tokyo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

const formatJst = (iso: string) => jstFormatter.format(new Date(iso));

const RoomChat = ({ roomId, roomTitle, userName }: RoomChatProps) => {
  // -----------------------------
  // state / ref
  // -----------------------------
  const [menu, setMenu] = useState<MenuState>(null);

  const listRef = useRef<HTMLDivElement | null>(null);
  const shouldJumpRef = useRef(true);
  const requestScrollToBottom = useCallback(() => {
    shouldJumpRef.current = true;
  }, []);
  const {
    canPost,
    messages,
    text,
    setText,
    busy,
    editingId,
    startEdit,
    cancelEdit,
    deleteMessage,
    submitMessage,
  } = useRoomMessages(roomId, requestScrollToBottom);

  // -----------------------------
  // derived data
  // -----------------------------
  let selectedMessage: Message | null = null;

  if (menu) {
    selectedMessage =
      messages.find((message) => message.id === menu.messageId) ?? null;
  }

  // -----------------------------
  // ui helper
  // -----------------------------
  const closeMenu = () => {
    setMenu(null);
  };

  const openMenu = (event: React.MouseEvent, message: Message) => {
    if (!canPost || !message.isMe) return;

    const selection = window.getSelection();
    if (selection && selection.toString().trim().length > 0) return;

    if (menu?.messageId === message.id) {
      closeMenu();
      return;
    }

    const margin = 8;
    const rawX = event.clientX;
    const rawY = event.clientY - margin;

    const halfMenuWidth = 72;
    const menuX = Math.max(
      halfMenuWidth + margin,
      Math.min(rawX, window.innerWidth - halfMenuWidth - margin),
    );
    const menuY = Math.max(
      112 + margin,
      Math.min(rawY, window.innerHeight - margin),
    );

    setMenu({
      messageId: message.id,
      x: menuX,
      y: menuY,
    });
  };

  const jumpToBottom = useCallback(() => {
    const listElement = listRef.current;
    if (!listElement) return;

    listElement.scrollTop = listElement.scrollHeight;
  }, []);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    void submitMessage();
  };

  // -----------------------------
  // effects
  // -----------------------------
  useEffect(() => {
    if ("scrollRestoration" in history) {
      history.scrollRestoration = "manual";
    }
  }, []);

  useEffect(() => {
    if (sessionStorage.getItem("scrollToBottomAfterReload") === "1") {
      shouldJumpRef.current = true;
    }
  }, []);

  useEffect(() => {
    if (!shouldJumpRef.current) return;
    if (messages.length === 0) return;

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        jumpToBottom();
        shouldJumpRef.current = false;
        sessionStorage.removeItem("scrollToBottomAfterReload");
      });
    });
  }, [messages.length, jumpToBottom]);

  useEffect(() => {
    document.body.classList.add("no-page-scroll");
    document.documentElement.classList.add("no-page-scroll");

    return () => {
      document.body.classList.remove("no-page-scroll");
      document.documentElement.classList.remove("no-page-scroll");
    };
  }, []);

  // -----------------------------
  // render
  // -----------------------------
  return (
    <div className="chat-panel" suppressHydrationWarning>
      <header className="chat-heading">
        <Link
          href="/#rooms"
          className="icon-button"
          aria-label="ルーム一覧へ戻る"
        >
          <ArrowLeft size={21} aria-hidden="true" />
        </Link>
        <span className="dialog-icon hidden sm:flex">
          <MessagesSquare size={24} aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h1 className="truncate text-base font-bold text-slate-800 sm:text-lg">
            {roomTitle}
          </h1>
          <p className="mt-1 truncate text-xs text-slate-500">
            ルームID: {roomId} · 作成者: {userName}
          </p>
        </div>
      </header>

      <div ref={listRef} className="chat-message-list">
        {messages.map((message) => (
          <div
            key={message.id}
            className={`w-full flex flex-col ${
              message.isMe ? "items-start" : "items-end"
            }`}
          >
            {!message.isMe && (
              <p className="text-xs font-semibold text-cyan-700">
                ユーザー
                <span className="text-xs text-slate-400">:</span>
                {message.userName}
              </p>
            )}

            <p
              className={`text-[11px] pb-1 ${
                message.isMe ? "text-cyan-700 mt-2" : "text-slate-400"
              }`}
            >
              {formatJst(message.createdAt)}
              {message.editedAt && (
                <span className="ml-2 md:text-[11px] sm:text-[9px] text-[7px] text-slate-500">
                  (編集済)
                </span>
              )}
            </p>

            <div
              className={`max-w-[80%] w-fit rounded-2xl px-3 py-2 text-sm shadow-sm ${
                message.isMe
                  ? "bg-cyan-600 text-white rounded-bl-sm cursor-pointer"
                  : "bg-white border border-slate-200/70 text-slate-700 rounded-br-sm"
              }`}
              onClick={(event) => openMenu(event, message)}
            >
              <p className="chat-message-body whitespace-pre-wrap break-words text-sm leading-relaxed">
                {message.body}
              </p>
            </div>
          </div>
        ))}

        {messages.length === 0 && (
          <p className="text-xs text-slate-500 text-center mt-8">
            まだメッセージがありません。
            {canPost && "最初の一言を送ってみましょう。"}
          </p>
        )}
      </div>

      {canPost && editingId !== null && (
        <div className="shrink-0 bg-white px-4 pt-2 sm:px-7">
          <div className="flex items-center gap-2">
            <div className="flex-1 rounded-t-2xl border border-slate-200 border-b-0 bg-amber-50 px-4 py-2 text-sm text-amber-700 shadow-sm">
              編集中です
            </div>
            <div className="shrink-0 w-[48px]" />
          </div>
        </div>
      )}

      {canPost ? (
        <form onSubmit={handleSubmit} className="chat-composer">
          <input
            suppressHydrationWarning
            type="text"
            aria-label="メッセージ"
            className="min-w-0 flex-1 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm focus:border-cyan-400 focus:bg-white"
            placeholder={
              editingId !== null ? "メッセージを編集..." : "メッセージを送信..."
            }
            value={text}
            onChange={(event) => setText(event.target.value)}
          />

          <button
            type="submit"
            className="button-primary !px-3 sm:!px-5"
            disabled={!text.trim() || busy}
          >
            <Send size={17} aria-hidden="true" />
            {editingId !== null ? "保存" : "送信"}
          </button>

          {editingId !== null && (
            <button
              type="button"
              className="chat-composer-cancel button-secondary !px-2 !text-xs"
              onClick={cancelEdit}
            >
              キャンセル
            </button>
          )}
        </form>
      ) : (
        <div className="chat-guest-notice">
          <LockKeyhole
            size={17}
            className="shrink-0 text-cyan-600"
            aria-hidden="true"
          />
          <p>発言するには、上部メニューからログインしてください。</p>
        </div>
      )}

      {canPost && menu && selectedMessage && (
        <>
          <div className="fixed inset-0 z-40 bg-black/5" onClick={closeMenu} />

          <div
            className="chat-action-menu fixed z-50 w-36 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl"
            style={{
              left: menu.x,
              top: menu.y,
              transform: "translate(-50%, -100%)",
            }}
            onClick={(event) => event.stopPropagation()}
          >
            <button
              type="button"
              className="block w-full px-4 py-3 text-left text-sm font-medium text-slate-700 transition hover:bg-slate-50"
              onClick={() => {
                closeMenu();
                startEdit(selectedMessage);
              }}
            >
              <Pencil size={15} className="mr-2 inline" aria-hidden="true" />
              編集
            </button>

            <button
              type="button"
              className="block w-full border-t border-slate-100 px-4 py-3 text-left text-sm font-medium text-red-600 transition hover:bg-red-50"
              onClick={() => {
                closeMenu();
                deleteMessage(selectedMessage);
              }}
            >
              <Trash2 size={15} className="mr-2 inline" aria-hidden="true" />
              削除
            </button>
          </div>
        </>
      )}
    </div>
  );
};

export default RoomChat;
