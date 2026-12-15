// ヘッダーの移動・ルーム作成・一覧からの削除を、画面上の操作で確認します。
// 通信・ログイン情報・ページ移動はモックに置き換え、呼び出し内容を expect で比較します。
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSession } from "next-auth/react";
import Header from "@/app/components/Header";
import CreateRoomButton from "@/app/components/CreateRoomButton";
import RoomsList from "@/app/components/RoomsList";
import { toast } from "@/lib/toastPopup";
import { deferred, jsonResponse, renderUI } from "../../../helpers/ui";
const mockPush = jest.fn();
const mockRefresh = jest.fn();
let mockPath = "/";
jest.mock("next-auth/react", () => ({ useSession: jest.fn() }));
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
  usePathname: () => mockPath,
}));
jest.mock("@/lib/toastPopup", () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
let fetchMock: jest.Mock;
// 各テストでホーム画面・ログイン済み・通信成功の状態に戻します。
beforeEach(() => {
  jest.clearAllMocks();
  mockPath = "/";
  (useSession as jest.Mock).mockReturnValue({
    data: { userId: "1", user: { name: "Alice" } },
    status: "authenticated",
  });
  fetchMock = jest.fn().mockResolvedValue(jsonResponse({}));
  global.fetch = fetchMock;
  jest.spyOn(console, "error").mockImplementation(() => {});
});
// 一時的に差し替えた console.error を元に戻します。
afterEach(() => jest.restoreAllMocks());
// 投稿ボタンを押してダイアログの表示を待つ、共通の操作です。
const openPost = async () => {
  await userEvent.click(screen.getByRole("button", { name: "ルーム作成" }));
  return screen.findByRole("dialog", { name: "新規投稿" });
};
// タイトル欄を含むフォームに送信イベントを発生させます。
const submitPost = () =>
  fireEvent.submit(screen.getByLabelText("タイトル").closest("form")!);
describe("header navigation and room creation", () => {
  // ログイン状態を確認中は、操作ボタンをまだ表示しないことを確認します。
  it("waits for authentication before offering actions", () => {
    (useSession as jest.Mock).mockReturnValue({
      data: null,
      status: "loading",
    });
    renderUI(<CreateRoomButton />);
    expect(screen.getByRole("button", { name: "ルーム作成" })).toBeDisabled();
  });
  // 未ログインでは投稿画面を開かず、ログイン操作時に必要ならホームへ戻ることを確認します。
  it.each(["/", "/rooms/1"])(
    "opens login and returns home if needed (%s)",
    async (path) => {
      mockPath = path;
      const login = jest.fn();
      (useSession as jest.Mock).mockReturnValue({
        data: null,
        status: "unauthenticated",
      });
      renderUI(<Header onLoginClick={login} />);
      await userEvent.click(screen.getByRole("button", { name: "ルーム作成" }));
      expect(toast.error).toHaveBeenCalled();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      await userEvent.click(
        within(screen.getByRole("banner")).getByRole("button", {
          name: "ログイン / 新規登録",
        }),
      );
      expect(login).toHaveBeenCalledTimes(1);
      if (path !== "/") expect(mockPush).toHaveBeenCalledWith("/");
    },
  );
  // ホームボタンとユーザー名のクリックが、それぞれのページ移動を要求することを確認します。
  it("navigates to home and profile", async () => {
    renderUI(<Header onLoginClick={jest.fn()} />);
    expect(
      within(
        screen.getByRole("navigation", { name: "メインナビゲーション" }),
      ).getByRole("link", { name: "ホーム" }),
    ).toHaveAttribute("href", "/");
    expect(screen.getByRole("link", { name: "Aliceの設定" })).toHaveAttribute(
      "href",
      "/profile",
    );
  });
  // ボトムナビの導線と既存の作成画面を確認します。
  it.each(["ホーム", "検索", "設定"])(
    "provides the mobile %s link",
    (label) => {
      renderUI(<Header onLoginClick={jest.fn()} />);
      const nav = within(
        screen.getByRole("navigation", { name: "ボトムナビゲーション" }),
      );
      const paths: Record<string, string> = {
        ホーム: "/",
        検索: "/#room-search",
        設定: "/profile",
      };
      expect(nav.getByRole("link", { name: label })).toHaveAttribute(
        "href",
        paths[label],
      );
      expect(
        nav.getByRole("link", { name: "保存" }),
      ).toHaveAttribute("href", "/saved");
    },
  );
  it("opens the shared create dialog from the central mobile button", async () => {
    renderUI(<Header onLoginClick={jest.fn()} />);
    const nav = within(
      screen.getByRole("navigation", { name: "ボトムナビゲーション" }),
    );
    await userEvent.click(nav.getByRole("button", { name: "ルーム作成" }));
    expect(
      await screen.findByRole("dialog", { name: "新規投稿" }),
    ).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText("タイトル"), "モバイルから作成");
    await userEvent.click(screen.getByRole("button", { name: "投稿する" }));
    await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
    expect(fetchMock.mock.calls[0][1].body).toBe(
      JSON.stringify({ title: "モバイルから作成" }),
    );
  });
  // 検索はホームにある入力欄へフォーカスを移動します。
  it("focuses the existing search field from the mobile navigation", async () => {
    renderUI(
      <>
        <Header onLoginClick={jest.fn()} />
        <input id="room-search" aria-label="ルームを検索" />
      </>,
    );
    const input = screen.getByLabelText("ルームを検索");
    const scroll = jest.fn();
    input.scrollIntoView = scroll;
    const nav = within(
      screen.getByRole("navigation", { name: "ボトムナビゲーション" }),
    );
    await userEvent.click(nav.getByRole("link", { name: "検索" }));
    expect(input).toHaveFocus();
    expect(scroll).toHaveBeenCalledWith({ block: "center" });
  });
  // 未ログイン時の設定操作は既存のログイン画面につなぎます。
  it("opens login from the unauthenticated bottom navigation", async () => {
    (useSession as jest.Mock).mockReturnValue({
      data: null,
      status: "unauthenticated",
    });
    const login = jest.fn();
    renderUI(<Header onLoginClick={login} />);
    const nav = within(
      screen.getByRole("navigation", { name: "ボトムナビゲーション" }),
    );
    await userEvent.click(nav.getByRole("button", { name: "設定" }));
    expect(login).toHaveBeenCalledTimes(1);
  });
  // 空白だけのタイトルは送信せず、エラー表示後に投稿をキャンセルできることを確認します。
  it("rejects blank titles and allows cancellation", async () => {
    renderUI(<CreateRoomButton />);
    const dialog = await openPost();
    fireEvent.change(screen.getByLabelText("タイトル"), {
      target: { value: " " },
    });
    submitPost();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("タイトルを入力してください");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "キャンセル" }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText("タイトル")).not.toBeInTheDocument(),
    );
  });
  // 応答を保留して重複送信を確認し、成功後は余分な空白を除いた投稿と、現在地に応じた更新・移動を確認します。
  it.each(["/", "/profile"])(
    "posts once then navigates after success from %s",
    async (path) => {
      mockPath = path;
      const pending = deferred<Response>();
      fetchMock.mockReturnValue(pending.promise);
      renderUI(<CreateRoomButton />);
      const dialog = await openPost();
      fireEvent.change(screen.getByLabelText("タイトル"), {
        target: { value: "  New room  " },
      });
      submitPost();
      submitPost();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(
        within(dialog).getByRole("button", { name: "キャンセル" }),
      ).toBeDisabled();
      await act(async () => pending.resolve(jsonResponse({ id: 3 }, 201)));
      await waitFor(() =>
        expect(toast.success).toHaveBeenCalledWith("投稿しました"),
      );
      expect(fetchMock.mock.calls[0][1].body).toBe(
        JSON.stringify({ title: "New room" }),
      );
      if (path === "/") expect(mockRefresh).toHaveBeenCalledTimes(1);
      else expect(mockPush).toHaveBeenCalledWith("/");
    },
  );
  // 投稿の入力エラー・不正な応答・通信失敗の後も、下書きを残して再送信できることを確認します。
  it.each(["validation", "invalid-json", "offline"])(
    "retains a draft and restores controls after %s",
    async (kind) => {
      if (kind === "validation")
        fetchMock.mockResolvedValue(jsonResponse({ error: "invalid" }, 422));
      if (kind === "invalid-json")
        fetchMock.mockResolvedValue({
          ok: false,
          json: async () => {
            throw new SyntaxError();
          },
        });
      if (kind === "offline") fetchMock.mockRejectedValue(new Error("offline"));
      renderUI(<CreateRoomButton />);
      const dialog = await openPost();
      fireEvent.change(screen.getByLabelText("タイトル"), {
        target: { value: "Draft" },
      });
      submitPost();
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(screen.getByLabelText("タイトル")).toHaveValue("Draft");
      expect(
        within(dialog).getByRole("button", { name: "投稿する" }),
      ).toBeEnabled();
    },
  );
});
describe("room ownership and deletion", () => {
  const room = {
    id: 1,
    title: "Room",
    user_id: 1,
    created_at: "2026-01-01T00:00:00Z",
    user: { id: 1, name: "Alice" },
  };
  // 未ログインでもリンクをたどれますが、ルーム削除用の操作は表示しません。
  it("allows guests to follow a room link without offering deletion", () => {
    (useSession as jest.Mock).mockReturnValue({
      data: null,
      status: "unauthenticated",
    });
    renderUI(<RoomsList rooms={[room]} />);
    const link = screen.getByRole("link");
    expect(link).toHaveAttribute("href", "/rooms/1");
    expect(fireEvent.click(link)).toBe(true);
    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByLabelText("ルーム操作")).not.toBeInTheDocument();
  });
  // 未ログイン・確認中・ログイン済みのいずれも、新しいタブで開く操作を妨げません。
  it.each(["unauthenticated", "loading", "authenticated"])(
    "allows middle-click navigation while %s",
    (status) => {
      (useSession as jest.Mock).mockReturnValue({ data: null, status });
      renderUI(<RoomsList rooms={[room]} />);
      const event = new MouseEvent("auxclick", {
        button: 1,
        bubbles: true,
        cancelable: true,
      });

      fireEvent(screen.getByRole("link"), event);

      expect(event.defaultPrevented).toBe(false);
      expect(toast.error).not.toHaveBeenCalled();
    },
  );
  // 右クリックは中央クリックと区別し、既定動作を止めたりログインを開いたりしないことを確認します。
  it("preserves the browser context menu on right-click", () => {
    (useSession as jest.Mock).mockReturnValue({
      data: null,
      status: "unauthenticated",
    });
    renderUI(<RoomsList rooms={[room]} />);
    const event = new MouseEvent("auxclick", {
      button: 2,
      bubbles: true,
      cancelable: true,
    });

    fireEvent(screen.getByRole("link"), event);

    expect(event.defaultPrevented).toBe(false);
  });
  // 他人が作成したルームには、削除用の操作を表示しないことを確認します。
  it("does not offer deletion of another users room", () => {
    renderUI(<RoomsList rooms={[{ ...room, user_id: 2 }]} />);
    expect(screen.queryByLabelText("ルーム操作")).not.toBeInTheDocument();
  });
  // 確認で「いいえ」なら送信せず、「はい」で削除が成功すると一覧から消して画面を更新します。
  it("requires confirmation and removes a successfully deleted room", async () => {
    renderUI(<RoomsList rooms={[room]} />);
    await userEvent.click(screen.getByLabelText("ルーム操作"));
    await userEvent.click(screen.getByRole("button", { name: "いいえ" }));
    expect(fetchMock).not.toHaveBeenCalled();
    await userEvent.click(screen.getByLabelText("ルーム操作"));
    await userEvent.click(screen.getByRole("button", { name: "はい" }));
    await waitFor(() =>
      expect(screen.queryByText("Room")).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("削除しました"),
    );
    expect(mockRefresh).toHaveBeenCalled();
  });
  // 削除に失敗しても、再試行・キャンセルできることを確認します。
  it.each(["forbidden", "invalid-json", "offline"])(
    "restores deletion controls after %s so the user can retry",
    async (kind) => {
      if (kind === "forbidden")
        fetchMock.mockResolvedValue(jsonResponse({ error: "forbidden" }, 403));
      if (kind === "invalid-json")
        fetchMock.mockResolvedValue({
          ok: false,
          json: async () => {
            throw new SyntaxError();
          },
        });
      if (kind === "offline") fetchMock.mockRejectedValue(new Error("offline"));
      renderUI(<RoomsList rooms={[room]} />);
      await userEvent.click(screen.getByLabelText("ルーム操作"));
      await userEvent.click(screen.getByRole("button", { name: "はい" }));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(screen.getByText("Room")).toBeInTheDocument();
      expect(mockRefresh).not.toHaveBeenCalled();
      expect(screen.getByRole("button", { name: "はい" })).toBeEnabled();
      expect(screen.getByRole("button", { name: "いいえ" })).toBeEnabled();
    },
  );
});
