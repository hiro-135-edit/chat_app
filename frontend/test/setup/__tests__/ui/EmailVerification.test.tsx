// メールのリンクを開いただけで削除しないこと、StrictModeでもトークンを二重消費しないことを確認します。
import { StrictMode } from "react";
import { MantineProvider } from "@mantine/core";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSession, signOut, signIn } from "next-auth/react";
import EmailVerification from "@/app/components/EmailVerification";
import OAuthEmailSetup from "@/app/components/OAuthEmailSetup";
import { emailError } from "@/lib/auth/emailMessages";
import { renderUI, jsonResponse, deferred } from "../../../helpers/ui";
jest.mock("next-auth/react", () => ({
  useSession: jest.fn(),
  signOut: jest.fn(),
  signIn: jest.fn(),
}));
const mockReplace = jest.fn();
const mockRefresh = jest.fn();
const mockRouter = { replace: mockReplace, refresh: mockRefresh };
jest.mock("next/navigation", () => ({ useRouter: () => mockRouter }));
const mockLogin = jest.fn();
jest.mock("@/app/components/CommunityProvider", () => ({
  useCommunity: () => ({ requestLogin: mockLogin }),
}));
const update = jest.fn();
let fetchMock: jest.Mock;
const link = (purpose = "signup", token = "test-proof") =>
  window.history.replaceState(
    null,
    "",
    `/auth/verify#purpose=${purpose}&token=${token}`,
  );
beforeEach(() => {
  jest.clearAllMocks();
  update.mockResolvedValue({});
  (signOut as jest.Mock).mockResolvedValue({});
  (signIn as jest.Mock)
    .mockReset()
    .mockResolvedValue({ ok: true, error: null });
  (useSession as jest.Mock).mockReturnValue({
    status: "authenticated",
    update,
  });
  fetchMock = jest.fn().mockResolvedValue(jsonResponse({}));
  global.fetch = fetchMock;
  window.history.replaceState(null, "", "/auth/verify");
});
it("logs in once under StrictMode and navigates home without persisting the proof", async () => {
  link();
  (useSession as jest.Mock).mockReturnValue({
    status: "unauthenticated",
    update,
  });
  const storage = jest.spyOn(Storage.prototype, "setItem");
  const pending = deferred<{ ok: boolean; error: null }>();
  (signIn as jest.Mock).mockReturnValueOnce(pending.promise);
  renderUI(
    <StrictMode>
      <EmailVerification />
    </StrictMode>,
  );
  expect(window.location.hash).toBe("");
  expect(mockReplace).not.toHaveBeenCalled();
  expect(signIn).toHaveBeenCalledTimes(1);
  expect(signIn).toHaveBeenCalledWith("credentials", {
    mode: "verify_signup",
    token: "test-proof",
    redirect: false,
    callbackUrl: "/",
  });
  await act(async () => pending.resolve({ ok: true, error: null }));
  expect(await screen.findByText("登録が完了しました")).toBeInTheDocument();
  expect(mockReplace).toHaveBeenCalledWith("/");
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(mockLogin).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("button", { name: "ログイン画面を開く" }),
  ).not.toBeInTheDocument();
  expect(storage).not.toHaveBeenCalled();
  storage.mockRestore();
});
it("waits for the current session check and never replaces an authenticated account", async () => {
  link();
  (useSession as jest.Mock).mockReturnValue({ status: "loading", update });
  const view = renderUI(<EmailVerification />);
  expect(signIn).not.toHaveBeenCalled();
  (useSession as jest.Mock).mockReturnValue({
    status: "authenticated",
    update,
  });
  view.rerender(
    <MantineProvider env="test">
      <EmailVerification />
    </MantineProvider>,
  );
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "ログアウトしてから",
  );
  expect(signIn).not.toHaveBeenCalled();
  expect(mockReplace).not.toHaveBeenCalled();
});
it.each(["rejected", "offline", "missing-result"])(
  "does not navigate or show success after %s login",
  async (failure) => {
    link();
    (useSession as jest.Mock).mockReturnValue({
      status: "unauthenticated",
      update,
    });
    if (failure === "offline")
      (signIn as jest.Mock).mockRejectedValueOnce(new Error("通信エラー"));
    else
      (signIn as jest.Mock).mockResolvedValueOnce(
        failure === "rejected"
          ? { ok: false, error: "CredentialsSignin" }
          : undefined,
      );
    renderUI(<EmailVerification />);
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(mockReplace).not.toHaveBeenCalled();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(screen.queryByText("登録が完了しました")).not.toBeInTheDocument();
  },
);
it("inspects deletion but waits for the explicit final confirmation, then logs out", async () => {
  link("delete");
  fetchMock.mockResolvedValueOnce(
    jsonResponse({ email: "owner@example.test" }),
  );
  renderUI(<EmailVerification />);
  expect(
    await screen.findByText("対象：owner@example.test"),
  ).toBeInTheDocument();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock.mock.calls[0][0]).toContain("deletion/inspect");
  expect(signOut).not.toHaveBeenCalled();
  const pending = deferred<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  const button = screen.getByRole("button", {
    name: "同意してアカウントを削除する",
  });
  await userEvent.click(button);
  expect(button).toBeDisabled();
  await act(async () => pending.resolve(jsonResponse({})));
  expect(
    await screen.findByText("アカウントを削除しました"),
  ).toBeInTheDocument();
  expect(signOut).toHaveBeenCalledWith({ redirect: false });
  expect(fetchMock.mock.calls[1][0]).toContain("deletion/confirm");
});
it.each(["delete", "change", "approve", "password"])(
  "requires a session for %s before any verification request",
  async (purpose) => {
    link(purpose);
    (useSession as jest.Mock).mockReturnValue({
      status: "unauthenticated",
      update,
    });
    renderUI(<EmailVerification />);
    await userEvent.click(
      await screen.findByRole("button", { name: "ログイン" }),
    );
    expect(mockLogin).toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  },
);
it.each([
  ["approve", "変更先を承認する", "change/approve", "変更先を承認しました"],
  [
    "password",
    "パスワードの変更を確定する",
    "password/confirm",
    "パスワードを変更しました",
  ],
])(
  "requires an explicit click for %s",
  async (purpose, button, path, result) => {
    link(purpose);
    renderUI(<EmailVerification />);
    const confirm = await screen.findByRole("button", { name: button });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByText("認証メールを再送")).not.toBeInTheDocument();
    await userEvent.click(confirm);
    expect(await screen.findByText(result)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/bff/auth/email/${path}`,
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ token: "test-proof" }),
      }),
    );
    expect(update).not.toHaveBeenCalled();
  },
);
it("opens the second proof in the same tab without reusing the previous approval", async () => {
  link("approve", "first");
  renderUI(
    <StrictMode>
      <EmailVerification />
    </StrictMode>,
  );
  await userEvent.click(
    await screen.findByRole("button", { name: "変更先を承認する" }),
  );
  expect(await screen.findByText("変更先を承認しました")).toBeInTheDocument();
  act(() => {
    link("change", "second");
    window.dispatchEvent(new HashChangeEvent("hashchange"));
  });
  const button = await screen.findByRole("button", {
    name: "メールアドレスの変更を確定する",
  });
  expect(window.location.hash).toBe("");
  expect(fetchMock).toHaveBeenCalledTimes(1);
  await userEvent.click(button);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/bff/auth/email/change/confirm",
    expect.objectContaining({ body: JSON.stringify({ token: "second" }) }),
  );
});
it("confirms an email change only after the button and refreshes canonical session", async () => {
  link("change");
  renderUI(<EmailVerification />);
  expect(fetchMock).not.toHaveBeenCalled();
  await userEvent.click(
    await screen.findByRole("button", {
      name: "メールアドレスの変更を確定する",
    }),
  );
  expect(
    await screen.findByText("メールアドレスを変更しました"),
  ).toBeInTheDocument();
  expect(update).toHaveBeenCalledWith();
});
it("preserves the session and shows an error when final deletion is rejected", async () => {
  link("delete");
  fetchMock
    .mockResolvedValueOnce(jsonResponse({ email: "owner@example.test" }))
    .mockResolvedValueOnce(
      jsonResponse({ error: "invalid_or_expired_token" }, 422),
    );
  renderUI(<EmailVerification />);
  await userEvent.click(
    await screen.findByRole("button", { name: "同意してアカウントを削除する" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("使用済み");
  expect(signOut).not.toHaveBeenCalled();
});
it("shows an expired link and supports generic resend without revealing existence", async () => {
  link();
  (useSession as jest.Mock).mockReturnValue({
    status: "unauthenticated",
    update,
  });
  (signIn as jest.Mock).mockResolvedValueOnce({
    ok: false,
    error: "invalid_or_expired_token",
  });
  fetchMock.mockResolvedValueOnce(jsonResponse({}, 202));
  renderUI(<EmailVerification />);
  expect(await screen.findByRole("alert")).toHaveTextContent("有効期限");
  fireEvent.change(screen.getByLabelText("メールアドレス"), {
    target: { value: "pending@example.test" },
  });
  await userEvent.click(
    screen.getByRole("button", { name: "認証メールを再送" }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("再送可能");
  expect(fetchMock.mock.calls[0][0]).toContain("/resend");
  expect(mockReplace).not.toHaveBeenCalled();
});
it("does not submit tokens absent from the fragment and handles failed resend", async () => {
  renderUI(<EmailVerification />);
  expect(await screen.findByRole("alert")).toHaveTextContent("リンクを再度");
  expect(fetchMock).not.toHaveBeenCalled();
  expect(signIn).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(jsonResponse({ error: "rate_limited" }, 429));
  fireEvent.change(screen.getByLabelText("メールアドレス"), {
    target: { value: "pending@example.test" },
  });
  await userEvent.click(
    screen.getByRole("button", { name: "認証メールを再送" }),
  );
  await waitFor(() =>
    expect(
      screen
        .getAllByRole("alert")
        .some((el) => el.textContent?.includes("上限")),
    ).toBe(true),
  );
});
it.each(["accepted", "rejected"])(
  "collects an unverified OAuth email (%s) without auto-login",
  async (result) => {
    link("signup");
    fetchMock.mockResolvedValueOnce(
      jsonResponse(
        result === "rejected" ? { error: "invalid_email_format" } : {},
        result === "rejected" ? 422 : 202,
      ),
    );
    renderUI(<OAuthEmailSetup />);
    fireEvent.change(await screen.findByLabelText("メールアドレス"), {
      target: { value: "oauth@example.test" },
    });
    await userEvent.click(
      screen.getByRole("button", { name: "認証メールを送信" }),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bff/auth/email/oauth",
      expect.objectContaining({
        body: JSON.stringify({
          token: "test-proof",
          email: "oauth@example.test",
        }),
      }),
    );
    expect(
      await screen.findByRole(result === "rejected" ? "alert" : "status"),
    ).toBeInTheDocument();
  },
);
it("requires a fresh OAuth login when no proof exists", async () => {
  renderUI(<OAuthEmailSetup />);
  expect(
    await screen.findByText("ログイン操作からやり直してください。"),
  ).toBeInTheDocument();
  expect(fetchMock).not.toHaveBeenCalled();
});
it.each([
  "unauthorized",
  "verified_email_required",
  "invalid_email_format",
  "unknown",
])("translates safe error %s", (code) => {
  expect(emailError(code)).not.toContain(code);
  expect(emailError(code).length).toBeGreaterThan(10);
});
