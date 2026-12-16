"use client";

import { useState } from "react";
import {
  Modal,
  Tabs,
  Button,
  TextInput,
  PasswordInput,
  Stack,
  Group,
  Divider,
} from "@mantine/core";
import { requestEmailAction } from "@/lib/auth/emailMessages";
import ThemeToggle from "./ThemeToggle";
import { signIn } from "next-auth/react";
import { errorMessages } from "@/lib/auth/errorMessages";

type Props = { opened: boolean; onClose: () => void };

const LoginModal = ({ opened, onClose }: Props) => {
  const [emailL, setEmailL] = useState("");
  const [passL, setPassL] = useState("");
  const [emailS, setEmailS] = useState("");
  const [passS, setPassS] = useState("");
  const [nameS, setNameS] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{
    type: "error" | "success";
    text: string;
  } | null>(null);

  const loginEmail = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const res = await signIn("credentials", {
        email: emailL,
        password: passL,
        mode: "login",
        redirect: false,
      });
      if (res?.error || !res?.ok) {
        setMsg({ type: "error", text: errorMessages(res?.error ?? undefined) });
      } else {
        setPassL("");
        onClose();
      }
    } catch {
      setMsg({
        type: "error",
        text: "通信エラーが発生しました。時間をおいてお試しください。",
      });
    } finally {
      setBusy(false);
    }
  };

  const signupEmail = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const response = await fetch("/api/bff/auth/signup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: nameS, email: emailS, password: passS }),
      });
      
      // catch() の内部では、Promiseの状態を判定して、失敗した場合だけ引数の関数を実行するというロジックが組まれています。
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setMsg({
          type: "error",
          text: errorMessages(data?.error_codes?.[0] || data?.error),
        });
        return;
      }
      setMsg({
        type: "success",
        text: "登録可能なメールアドレスの場合、確認メールを送信します。10分以内にリンクを開いてください。",
      });
      setEmailL(emailS);
      setPassS("");
      setPassL("");
    } catch {
      setMsg({
        type: "error",
        text: "通信エラーが発生しました。時間をおいてお試しください。",
      });
    } finally {
      setBusy(false);
    }
  };

  const resend = async (email: string) => {
    if (busy || !email.trim()) return;
    setBusy(true);
    setMsg(null);
    try {
      await requestEmailAction("resend", { email });
      setMsg({
        type: "success",
        text: "再送可能な仮登録がある場合、認証メールを送信します。24時間以上経過した場合は新規登録からやり直してください。",
      });
    } catch (err) {
      setMsg({
        type: "error",
        text: err instanceof Error ? err.message : "送信できませんでした。",
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal.Root opened={opened} onClose={onClose} centered>
      <Modal.Overlay className="bg-black/10" />

      <Modal.Content className=" !rounded-2xl text-cyan-400 md:!p-6 sm:!p-4">
        <Modal.Header className="bg-white text-cyan-400">
          <Modal.Title className=" text-cyan-400 !font-semibold  !text-sm sm:!text-base shrink-0 whitespace-nowrap">
            ログイン / 新規登録
          </Modal.Title>
          <Modal.CloseButton className="!bg-transparent !hover:bg-transparent !text-cyan-400" />
        </Modal.Header>

        <Modal.Body>
          <Stack>
            <Group className="!w-full !flex !flex-grow-1 gap-2 sm:[&>*]:!flex-1 [&>*]:!w-full !flex-col sm:!flex-row">
              <Button
                className=" !bg-cyan-400 text-white !hover:text-gray-200 !hover:bg-cyan-600 !font-semibold sm:!text-sm !text-xs shrink-0 whitespace-nowrap"
                onClick={() => signIn("google", { callbackUrl: "/" })}
              >
                Googleでログイン
              </Button>

              <Button
                className="!bg-cyan-400 text-white !hover:text-gray-200 !hover:bg-cyan-600 !font-semibold sm:!text-sm !text-xs shrink-0 whitespace-nowrap"
                onClick={() => signIn("twitter", { callbackUrl: "/" })}
              >
                Xでログイン
              </Button>
            </Group>

            <Divider
              className=" pt-2 !font-semibold sm:!text-sm !text-xs"
              label="または"
            />

            <Tabs defaultValue="login" variant="unstyled">
              <Tabs.List className="p-1 !flex !flex-col sm:!flex-row border-b border-gray-200">
                <Tabs.Tab
                  value="login"
                  className="flex-1 bg-white text-cyan-400 font-semibold py-2 !border-0 hover:bg-gray-200 hover:text-cyan-600 hover:!border-b-2 hover:!border-gray-300 data-[active=true]:!border-b-2 data-[active=true]:!border-cyan-500 sm:!text-sm !text-xs"
                >
                  メールでログイン
                </Tabs.Tab>

                <Tabs.Tab
                  value="signup"
                  className="flex-1 bg-white text-cyan-400 font-semibold py-2 !border-0 hover:bg-gray-200 hover:text-cyan-600 hover:!border-b-2 hover:!border-gray-300 data-[active=true]:!border-b-2 data-[active=true]:!border-cyan-500 sm:!text-sm !text-xs"
                >
                  新規登録
                </Tabs.Tab>
              </Tabs.List>

              <Tabs.Panel value="login" pt="sm">
                <form onSubmit={loginEmail}>
                  <Stack>
                    <TextInput
                      label="メール"
                      value={emailL}
                      onChange={(e) => setEmailL(e.currentTarget.value)}
                      required
                      type="email"
                      classNames={{
                        input: "border-none !bg-gray-200 text-black",
                        label: "font-semibold sm:!text-sm !text-xs",
                      }}
                    />

                    <PasswordInput
                      label="パスワード"
                      value={passL}
                      onChange={(e) => setPassL(e.currentTarget.value)}
                      required
                      classNames={{
                        input:
                          "!border-none !bg-gray-200 text-black focus:ring-cyan-400 focus:border-cyan-400",
                        label: "font-semibold sm:!text-sm !text-xs",
                      }}
                    />

                    <Button
                      type="submit"
                      loading={busy}
                      className="!bg-cyan-400 text-white hover:text-gray-200 !hover:bg-cyan-600 !font-semibold sm:!text-sm !text-xs"
                    >
                      ログイン
                    </Button>
                  </Stack>
                </form>
                <Button
                  variant="subtle"
                  className="mt-3 !w-full"
                  disabled={busy || !emailL.trim()}
                  onClick={() => void resend(emailL)}
                >
                  認証メールを再送
                </Button>
              </Tabs.Panel>

              <Tabs.Panel value="signup" pt="sm">
                <form onSubmit={signupEmail}>
                  <Stack>
                    <TextInput
                      label="名前"
                      value={nameS}
                      onChange={(e) => setNameS(e.currentTarget.value)}
                      required
                      classNames={{
                        input: "border-none !bg-gray-200 text-black",
                        label: "font-semibold sm:!text-sm !text-xs",
                      }}
                    />

                    <TextInput
                      label="メール"
                      value={emailS}
                      onChange={(e) => setEmailS(e.currentTarget.value)}
                      required
                      type="email"
                      classNames={{
                        input: "border-none !bg-gray-200 text-black",
                        label: "font-semibold sm:!text-sm !text-xs",
                      }}
                    />

                    <PasswordInput
                      label="パスワード"
                      value={passS}
                      onChange={(e) => setPassS(e.currentTarget.value)}
                      required
                      classNames={{
                        input: "border-none !bg-gray-200 text-black",
                        label: "font-semibold sm:!text-sm !text-xs",
                      }}
                    />

                    <Button
                      type="submit"
                      loading={busy}
                      className="!bg-cyan-400 text-white hover:text-gray-200 !hover:bg-cyan-600 !font-semibold sm:!text-sm !text-xs"
                    >
                      登録
                    </Button>
                  </Stack>
                </form>
                <Button
                  variant="subtle"
                  className="mt-3 !w-full"
                  disabled={busy || !emailS.trim()}
                  onClick={() => void resend(emailS)}
                >
                  認証メールを再送
                </Button>
              </Tabs.Panel>
            </Tabs>

            {msg && (
              <p
                role={msg.type === "error" ? "alert" : "status"}
                className={`mt-2 text-sm font-semibold whitespace-pre-line ${msg.type === "error" ? "text-red-500" : "text-cyan-600"}`}
              >
                {msg.text}
              </p>
            )}
            <ThemeToggle />
          </Stack>
        </Modal.Body>
      </Modal.Content>
    </Modal.Root>
  );
};

export default LoginModal;
