import { screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RoomChat from "@/app/components/RoomChat";
import { renderWithProviders } from "../../../render";
import { useSession } from "next-auth/react";
import { toast } from "@/lib/toastPopup";

// チャット画面をテスト用のDOM（画面の要素）に描画し、ユーザー操作と表示結果を確認します。
// 通信・ログイン状態・通知はモック（本物の代わりに結果や呼び出しを管理するもの）に置き換えます。
// jest.fn() は呼び出し回数や引数を記録する関数で、後から expect(...) で確認できます。
const mockRefresh = jest.fn();

// useSession だけを差し替え、テストごとにログイン状態を設定できるようにします。
jest.mock("next-auth/react", () => ({
  ...jest.requireActual("next-auth/react"),
  useSession: jest.fn(),
}));

// 実際に画面を再読み込みせず、refresh が呼ばれたかを記録します。
jest.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

// 通知を実際に表示する代わりに、成功・失敗時の通知文を確認します。
jest.mock("@/lib/toastPopup", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));

// fetch の戻り値を再現します。200番台は成功、それ以外は失敗として扱います。
const makeJsonResponse = (data: unknown, status = 200) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => JSON.stringify(data),
  json: async () => data,
  headers: {
    get: (key: string) =>
      key.toLowerCase() === "content-type" ? "application/json" : null,
  },
});

// 各テストで使う、自分が投稿したメッセージの共通データです。
const originalMessage = {
  id: 10,
  body: "hello",
  room_id: 1,
  user_id: 1,
  created_at: "2026-01-18T00:00:00.000Z",
  edited_at: null as string | null,
  user: { id: 1, name: "TestUser" },
};

// 認証情報を渡す SessionProvider と一緒に、同じ条件のチャット画面を描画します。
const renderChat = () =>
  renderWithProviders(
    <RoomChat
      roomId={1}
      roomTitle="Test room"
      roomTime="2026-01-18T00:00:00.000Z"
      userName="TestUser"
    />,
  );

// TypeScript に「この関数は Jest のモック」と伝え、戻り値を設定できるようにします。
const useSessionMock = useSession as jest.Mock;
let fetchMock: jest.Mock;

// describe は関連するテストのまとまり、it は1つの確認項目を表します。
describe("RoomChat", () => {
  // 各テストの前に呼び出し履歴と保存データを消し、ログイン済みの状態から始めます。
  beforeEach(() => {
    jest.clearAllMocks();
    sessionStorage.clear();
    useSessionMock.mockReturnValue({
      data: {
        userId: "1",
        user: { name: "TestUser", email: "test@example.com" },
      },
      status: "authenticated",
    });

    // APIの代わりにメモリ上でメッセージを管理し、取得・投稿・編集・削除を再現します。
    let messages = [{ ...originalMessage }];
    fetchMock = jest.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";

      if (method === "GET" && url === "/api/bff/messages?roomId=1") {
        // 一覧取得：その時点で保存されているメッセージを返します。
        return makeJsonResponse(messages);
      }
      if (method === "POST" && url === "/api/bff/messages?roomId=1") {
        // 投稿：送られた本文に新しいIDを付け、一覧に追加して201（作成成功）を返します。
        const { body } = JSON.parse(String(init?.body));
        const created = { ...originalMessage, id: 11, body };
        messages = [...messages, created];
        return makeJsonResponse(created, 201);
      }
      if (method === "PATCH" && url === "/api/bff/messages/10?roomId=1") {
        // 編集：本文と編集日時を更新したメッセージを返します。
        const { body } = JSON.parse(String(init?.body));
        const updated = {
          ...originalMessage,
          body,
          edited_at: "2026-01-18T00:30:00.000Z",
        };
        messages = [updated];
        return makeJsonResponse(updated);
      }
      if (method === "DELETE" && url === "/api/bff/messages/10?roomId=1") {
        // 削除：一覧を空にし、204（本文なしの成功）を再現します。
        messages = [];
        return makeJsonResponse(null, 204);
      }
      // 想定していない通信は成功させず、テスト中に気付けるようエラーにします。
      return makeJsonResponse({ error: "unexpected_fetch" }, 500);
    });
    global.fetch = fetchMock as typeof fetch;
  });

  it("loads messages and recognizes numeric user IDs against the string session ID", async () => {
    // 準備：APIの user_id は数値の1、ログイン情報の userId は文字列の"1"です。
    const user = userEvent.setup();
    renderChat();

    // 実行：findByText で非同期の表示を待ち、user.click でクリックを再現します。
    await user.click(await screen.findByText("hello"));

    // 確認：同じ投稿者と判定され、編集ボタンが表示されることを検証します。
    expect(screen.getByRole("button", { name: "編集" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/bff/messages?roomId=1", {
      cache: "no-store",
    });
  });

  it("lets guests read messages without posting, editing, or deleting", async () => {
    // 未ログインでも本文は表示し、入力欄・送信・編集・削除は表示しません。
    const user = userEvent.setup();
    useSessionMock.mockReturnValue({ data: null, status: "unauthenticated" });
    renderChat();

    await user.click(await screen.findByText("hello"));

    expect(screen.getByText("発言するには、上部メニューからログインしてください。")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /送信|保存|編集|削除/ })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/bff/messages?roomId=1", { cache: "no-store" });
  });

  it("waits for the session check without offering write controls", () => {
    useSessionMock.mockReturnValue({ data: null, status: "loading" });
    renderChat();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "送信" })).not.toBeInTheDocument();
  });

  it("removes editing controls when the session expires while editing", async () => {
    const user = userEvent.setup();
    const view = renderChat();
    await user.click(await screen.findByText("hello"));
    await user.click(screen.getByRole("button", { name: "編集" }));
    expect(screen.getByRole("button", { name: "保存" })).toBeInTheDocument();

    useSessionMock.mockReturnValue({ data: null, status: "unauthenticated" });
    view.rerender(<RoomChat roomId={1} roomTitle="Test room" roomTime="2026-01-18T00:00:00.000Z" userName="TestUser" />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByText("編集中です")).not.toBeInTheDocument();
    await user.click(screen.getByText("hello"));
    expect(screen.queryByRole("button", { name: /送信|保存|編集|削除/ })).not.toBeInTheDocument();
    expect(fetchMock.mock.calls.every(([, init]) => !init?.method || init.method === "GET")).toBe(true);
  });

  it("does not offer editing for another user's message", async () => {
    const user = userEvent.setup();
    // 次の通信だけ他人の投稿を返し、編集ボタンが表示されないことを確認します。
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse([{ ...originalMessage, user_id: 2 }]),
    );
    renderChat();

    await user.click(await screen.findByText("hello"));

    // queryByRole は要素がない場合に null を返すため、「表示されない」の確認に使います。
    expect(screen.queryByRole("button", { name: "編集" })).not.toBeInTheDocument();
  });

  it("posts trimmed text, reloads messages, and clears the input", async () => {
    // 前後に空白のある本文を送り、空白が除かれた本文で投稿・表示されることを確認します。
    const user = userEvent.setup();
    renderChat();
    await screen.findByText("hello");

    await user.type(screen.getByRole("textbox"), "  new message  ");
    await user.click(screen.getByRole("button", { name: "送信" }));

    expect(await screen.findByText("new message")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bff/messages?roomId=1",
      expect.objectContaining({
        // objectContaining は、指定した項目だけが一致するかを確認します。
        method: "POST",
        body: JSON.stringify({ roomId: 1, body: "new message" }),
      }),
    );
    // waitFor は非同期処理で通知されるまで、確認が成功するのを待ちます。
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("送信しました"));
    // 初回の一覧取得・投稿・投稿後の一覧再取得で、通信は合計3回です。
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("keeps the draft after a rejected post and displays validation errors", async () => {
    // 投稿APIが422（入力内容のエラー）を返しても、下書きが残り再送信できることを確認します。
    const user = userEvent.setup();
    renderChat();
    await screen.findByText("hello");
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ errors: ["first error", "second error"] }, 422),
    );

    await user.type(screen.getByRole("textbox"), "draft");
    await user.click(screen.getByRole("button", { name: "送信" }));

    expect(toast.error).toHaveBeenCalledWith("first error\nsecond error");
    expect(screen.getByRole("textbox")).toHaveValue("draft");
    expect(screen.getByRole("button", { name: "送信" })).toBeEnabled();
    expect(screen.queryByText("draft")).not.toBeInTheDocument();
  });

  it("updates a message and leaves edit mode after saving", async () => {
    // 編集を開いて本文を変更・保存し、更新APIの内容と編集後の表示を確認します。
    const user = userEvent.setup();
    renderChat();
    await user.click(await screen.findByText("hello"));
    await user.click(screen.getByRole("button", { name: "編集" }));
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "  edited message  ");
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(await screen.findByText("edited message")).toBeInTheDocument();
    expect(screen.getByText("(編集済)")).toBeInTheDocument();
    expect(screen.queryByText("編集中です")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/bff/messages/10?roomId=1",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ body: "edited message" }),
      }),
    );
    expect(toast.success).toHaveBeenCalledWith("編集しました");
  });

  it("exits edit mode without a request when the message has not changed", async () => {
    // 本文を変えずに保存した場合は、初回取得以外の通信をせず編集を終了します。
    const user = userEvent.setup();
    renderChat();
    await user.click(await screen.findByText("hello"));
    await user.click(screen.getByRole("button", { name: "編集" }));
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("編集中です")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("");
  });

  it("preserves the message and draft when the edit window has expired", async () => {
    // APIが編集期限切れを返す状況を再現し、元の投稿と編集中の本文が残ることを確認します。
    // ここでは画面のエラー処理を確認し、実際の1時間の境界判定はモデルのテストで扱います。
    const user = userEvent.setup();
    renderChat();
    await user.click(await screen.findByText("hello"));
    await user.click(screen.getByRole("button", { name: "編集" }));
    await user.clear(screen.getByRole("textbox"));
    await user.type(screen.getByRole("textbox"), "edited message");
    fetchMock.mockResolvedValueOnce(
      makeJsonResponse({ error: "edit_window_expired" }, 403),
    );
    await user.click(screen.getByRole("button", { name: "保存" }));

    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(screen.getByRole("textbox")).toHaveValue("edited message");
    expect(screen.getByRole("button", { name: "保存" })).toBeEnabled();
    expect(toast.error).toHaveBeenCalledWith(
      "このメッセージは送信から1時間を超えたため編集できません。",
    );
  });

  it("removes a message after a successful delete and refreshes the route", async () => {
    // 削除APIの成功後に投稿が消え、画面更新と成功通知がそれぞれ呼ばれることを確認します。
    const user = userEvent.setup();
    renderChat();
    await user.click(await screen.findByText("hello"));
    await user.click(screen.getByRole("button", { name: "削除" }));

    await waitFor(() => expect(screen.queryByText("hello")).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith("/api/bff/messages/10?roomId=1", {
      method: "DELETE",
      cache: "no-store",
    });
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    expect(toast.success).toHaveBeenCalledWith("削除に成功しました");
  });

  it("keeps a message when deletion fails", async () => {
    // 削除APIが403（操作が許可されない）を返したら、投稿を残してエラーを通知します。
    const user = userEvent.setup();
    renderChat();
    await user.click(await screen.findByText("hello"));
    fetchMock.mockResolvedValueOnce(makeJsonResponse({ error: "forbidden" }, 403));
    await user.click(screen.getByRole("button", { name: "削除" }));

    expect(screen.getByText("hello")).toBeInTheDocument();
    expect(mockRefresh).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("forbidden");
  });
});
