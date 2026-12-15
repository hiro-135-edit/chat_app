"use client";
import { useState } from "react";
import { Button, Modal, Stack } from "@mantine/core";
import { requestEmailAction } from "@/lib/auth/emailMessages";

type Props = { opened: boolean; onClose: () => void };
export default function DeleteAccountModal({ opened, onClose }: Props) {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [sent, setSent] = useState(false);
  async function request(e: React.FormEvent) {
    e.preventDefault();
    if (busy || sent) return;
    setBusy(true);
    setMessage("");
    try {
      await requestEmailAction("deletion/request");
      setSent(true);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "送信できませんでした。");
    } finally {
      setBusy(false);
    }
  }
  function close() {
    if (!busy) {
      setMessage("");
      setSent(false);
      onClose();
    }
  }
  return (
    <Modal.Root opened={opened} onClose={close} centered>
      <Modal.Overlay className="bg-black/10" />
      <Modal.Content className="!rounded-2xl md:!p-6 sm:!p-4">
        <Modal.Header className="bg-white text-slate-800">
          <Modal.Title className="!font-semibold">アカウント削除</Modal.Title>
          <Modal.CloseButton disabled={busy} />
        </Modal.Header>
        <Modal.Body>
          <form onSubmit={request}>
            <Stack>
              <p className="text-sm leading-relaxed text-slate-700">
                削除を確定すると、作成したルームとその中のメッセージ、ご自身の投稿、保存済み情報、通知、閲覧履歴、外部ログインの連携情報が削除されます。元に戻せません。
              </p>
              <p className="text-sm leading-relaxed text-slate-600">
                登録済みのメールアドレスへ確認リンクを送信します。有効期限は15分です。メールのリンクを開いた後、最終確認ボタンを押すまで削除されません。
              </p>
              {message && (
                <p role="alert" className="text-sm text-red-500">
                  {message}
                </p>
              )}
              {sent && (
                <p role="status" className="text-sm text-cyan-600">
                  削除確認メールの送信を受け付けました。メールをご確認ください。
                </p>
              )}
              <div className="flex flex-col gap-3 sm:flex-row">
                <Button
                  type="button"
                  variant="default"
                  className="!min-h-11"
                  disabled={busy}
                  onClick={close}
                >
                  {sent ? "閉じる" : "キャンセル"}
                </Button>
                <Button
                  type="submit"
                  loading={busy}
                  disabled={sent}
                  className="!min-h-11 !bg-cyan-700 !text-white"
                >
                  削除確認メールを送信
                </Button>
              </div>
            </Stack>
          </form>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
}
