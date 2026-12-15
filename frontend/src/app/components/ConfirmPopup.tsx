"use client";

import { Dialog } from "@headlessui/react";
import { Trash2 } from "lucide-react";

type Props = {
  open: boolean;
  title: string;
  description?: string;
  busy?: boolean;
  onCancel: () => void;
  onConfirm: () => void;
};

export default function ConfirmPopup({
  open,
  title,
  description = "削除したルームは元に戻せません。",
  busy = false,
  onCancel,
  onConfirm,
}: Props) {
  return (
    <Dialog
      open={open}
      onClose={() => {
        if (!busy) onCancel();
      }}
      className="fixed inset-0 z-50"
    >
      <div
        className="fixed inset-0 bg-slate-900/30 backdrop-blur-sm"
        aria-hidden="true"
      />
      <div className="fixed inset-0 flex items-center justify-center p-4">
        <Dialog.Panel className="dialog-card">
          <span className="mb-4 inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-red-50 text-red-500">
            <Trash2 size={23} aria-hidden="true" />
          </span>
          <Dialog.Title className="text-lg font-bold text-slate-800">
            {title}
          </Dialog.Title>
          <Dialog.Description className="mt-2 text-sm text-slate-500">
            {description}
          </Dialog.Description>
          <div className="mt-6 flex justify-end gap-3">
            <button
              type="button"
              className="button-secondary"
              onClick={onCancel}
              disabled={busy}
            >
              いいえ
            </button>
            <button
              type="button"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-red-700 disabled:opacity-50"
              onClick={onConfirm}
              disabled={busy}
            >
              <Trash2 size={16} aria-hidden="true" />
              {busy ? "削除中..." : "はい"}
            </button>
          </div>
        </Dialog.Panel>
      </div>
    </Dialog>
  );
}
