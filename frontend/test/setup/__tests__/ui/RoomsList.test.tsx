// test/__tests__/ui/RoomsList.test.tsx
// 渡されたルーム一覧のタイトルが、未ログインでも画面に表示されるかを確認します。
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import RoomsList from "@/app/components/RoomsList";
import { renderWithProviders } from "@/../test/render";
import { useSession } from "next-auth/react";

// 認証用の他の機能は残し、useSession だけを結果を指定できるモックに置き換えます。
jest.mock("next-auth/react", () => {
  const actual = jest.requireActual("next-auth/react");
  return {
    ...actual,
    useSession: jest.fn(),
  };
});

const useSessionMock = useSession as jest.Mock;

describe("RoomsList", () => {
  // 準備：未ログインの状態にして、タイトルが room-a のルームを1件渡します。
  it("renders room titles", () => {
    useSessionMock.mockReturnValue({
      data: null,
      status: "unauthenticated",
    });

    // 実行：認証情報を渡す共通の仕組みと一緒に、ルーム一覧を描画します。
    renderWithProviders(
      <RoomsList
        rooms={[
          {
            id: 1,
            title: "room-a",
            user_id: 1,
            created_at: "2026-01-18T00:00:00.000Z",
            user: { id: 1, name: "u" },
          },
        ]}
      />,
    );

    // 確認：指定したタイトルを持つ要素が画面に存在することを期待します。
    expect(screen.getByText("room-a")).toBeInTheDocument();
  });
});

describe("room discovery", () => {
  const rooms = [
    {
      id: 1,
      title: "Coffee room",
      user_id: 1,
      created_at: "2026-01-01T00:00:00Z",
      user: { id: 1, name: "Alice" },
    },
    {
      id: 2,
      title: "ゲームの部屋",
      user_id: 2,
      created_at: "2026-01-03T00:00:00Z",
      user: { id: 2, name: "Bob" },
    },
    {
      id: 3,
      title: "読書の部屋",
      user_id: 1,
      created_at: "2026-01-02T00:00:00Z",
      user: { id: 1, name: "Alice" },
    },
  ];
  const titles = () =>
    screen
      .getAllByRole("article")
      .map((card) => card.querySelector("h3")?.textContent);

  beforeEach(() => {
    useSessionMock.mockReturnValue({
      data: { userId: "1" },
      status: "authenticated",
    });
  });

  it("searches titles without case sensitivity and clears an empty result", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RoomsList rooms={rooms} />);
    await user.type(
      screen.getByRole("searchbox", { name: "ルームを検索" }),
      "COFFEE",
    );
    expect(titles()).toEqual(["Coffee room"]);
    expect(screen.getByRole("status")).toHaveTextContent("1 / 3 件");
    await user.type(screen.getByRole("searchbox"), "missing");
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(
      screen.getByText("ルームが見つかりませんでした"),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "検索条件をクリア" }));
    expect(titles()).toHaveLength(3);
  });

  it("sorts real room dates and names without changing the input data", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RoomsList rooms={rooms} />);
    expect(titles()).toEqual(["ゲームの部屋", "読書の部屋", "Coffee room"]);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "並び替え" }),
      "oldest",
    );
    expect(titles()).toEqual(["Coffee room", "読書の部屋", "ゲームの部屋"]);
    await user.selectOptions(screen.getByRole("combobox"), "title");
    expect(titles()).toEqual(
      [...rooms]
        .sort((a, b) => a.title.localeCompare(b.title, "ja"))
        .map((room) => room.title),
    );
    expect(rooms.map((room) => room.id)).toEqual([1, 2, 3]);
  });

  it("filters the signed-in user's rooms and retains that filter when switching views", async () => {
    const user = userEvent.setup();
    renderWithProviders(<RoomsList rooms={rooms} />);
    await user.click(screen.getByRole("button", { name: "自分のルーム" }));
    expect(titles()).toEqual(["読書の部屋", "Coffee room"]);
    await user.click(screen.getByRole("button", { name: "リスト表示" }));
    expect(screen.getByRole("button", { name: "リスト表示" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(titles()).toEqual(["読書の部屋", "Coffee room"]);
    await user.click(screen.getByRole("button", { name: "グリッド表示" }));
    expect(
      screen.getByRole("button", { name: "グリッド表示" }),
    ).toHaveAttribute("aria-pressed", "true");
    await user.click(screen.getByRole("button", { name: "新着" }));
    expect(titles()).toHaveLength(3);
  });

  it("keeps unavailable features disabled and does not invent counts or categories", () => {
    useSessionMock.mockReturnValue({ data: null, status: "unauthenticated" });
    renderWithProviders(<RoomsList rooms={rooms} />);
    expect(screen.getByRole("button", { name: "自分のルーム" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "閲覧履歴" })).toBeEnabled();
    expect(screen.queryByText("人気")).not.toBeInTheDocument();
    screen
      .getAllByRole("button", { name: "ルームを保存" })
      .forEach((button) => expect(button).toBeEnabled());
    expect(screen.getAllByText("# カテゴリー未設定")).toHaveLength(3);
    expect(screen.getAllByLabelText("メッセージ件数は未対応")).toHaveLength(3);
  });

  it("updates the directory after a server refresh and handles an empty room list", () => {
    const view = renderWithProviders(<RoomsList rooms={rooms} />);
    view.rerender(<RoomsList rooms={[]} />);
    expect(screen.queryByRole("article")).not.toBeInTheDocument();
    expect(screen.getByText("まだルームがありません")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "ルーム作成" }),
    ).toBeInTheDocument();
  });
});
