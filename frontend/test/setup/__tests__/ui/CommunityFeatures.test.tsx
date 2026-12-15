// 実際の共通Provider・画面を使い、認証切り替え、保存、通知、履歴、テーマを検証します。
import {
  act,
  cleanup,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSession } from "next-auth/react";
import {
  CommunityProvider,
  useCommunity,
} from "@/app/components/CommunityProvider";
import BookmarkButton from "@/app/components/BookmarkButton";
import SavedRoomsLink from "@/app/components/SavedRoomsLink";
import NotificationLink from "@/app/components/NotificationLink";
import NotificationList from "@/app/components/NotificationList";
import RoomLibrary from "@/app/components/RoomLibrary";
import RoomVisitRecorder from "@/app/components/RoomVisitRecorder";
import ThemeToggle from "@/app/components/ThemeToggle";
import {
  HISTORY_KEY,
  readGuestHistory,
  recordGuestVisit,
  removeGuestVisits,
} from "@/lib/community/guestHistory";
import { deferred, jsonResponse, renderUI } from "../../../helpers/ui";
import { toast } from "@/lib/toastPopup";

jest.unmock("@/app/components/CommunityProvider");
jest.mock("next-auth/react", () => ({ useSession: jest.fn() }));
jest.mock("@/lib/toastPopup", () => ({
  toast: { error: jest.fn(), success: jest.fn() },
}));
const session = useSession as jest.Mock;
const room = {
  id: 7,
  title: "Coffee room",
  user_id: 1,
  user: { id: 1, name: "Alice" },
  created_at: "2026-01-01T00:00:00Z",
};
const otherRoom = { ...room, id: 8, title: "Another room" };
const notification = {
  id: 11,
  room_id: 7,
  room_title: "Coffee room",
  actor_name: "Bob",
  message_preview: "Hello!",
  created_at: "2026-12-11T01:00:00Z",
  read_at: null as string | null,
};
let fetchMock: jest.Mock;
let saved: number[];
let notices: (typeof notification)[];
let visits: (typeof room & { last_viewed_at: string })[];
const writes = () =>
  fetchMock.mock.calls.filter(
    ([, options]) => options?.method && options.method !== "GET",
  );
function BadgeProbe() {
  const { unreadCount, notificationError, refreshUnread, reloadBookmarks } =
    useCommunity();
  return (
    <>
      <output aria-label="未読件数">{unreadCount ?? "loading"}</output>
      {notificationError && <p>{notificationError}</p>}
      <button onClick={() => void refreshUnread()}>通知を更新</button>
      <button onClick={() => void reloadBookmarks()}>保存を更新</button>
    </>
  );
}
const feature = (children: React.ReactNode, login = jest.fn()) => ({
  ...renderUI(
    <CommunityProvider onLoginRequired={login}>{children}</CommunityProvider>,
  ),
  login,
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  document.documentElement.setAttribute("data-mantine-color-scheme", "light");
  session.mockReturnValue({
    status: "authenticated",
    data: { userId: "1", user: { name: "Alice" } },
  });
  saved = [7];
  notices = [{ ...notification }];
  visits = [{ ...room, last_viewed_at: "2026-12-11T01:00:00Z" }];
  fetchMock = jest.fn(async (url: string, options: RequestInit = {}) => {
    const path = url.replace("/api/bff/personal/", "");
    if (path === "bookmarks/ids") return jsonResponse({ room_ids: [...saved] });
    if (path === "notifications/unread_count")
      return jsonResponse({
        unread_count: notices.filter((item) => !item.read_at).length,
      });
    if (path.startsWith("notifications?") || path === "notifications")
      return jsonResponse({
        notifications: [...notices],
        unread_count: notices.filter((item) => !item.read_at).length,
        next_cursor: null,
      });
    if (path.startsWith("bookmarks/") && options.method) {
      const id = Number(path.split("/")[1]);
      saved =
        options.method === "DELETE"
          ? saved.filter((value) => value !== id)
          : [...new Set([...saved, id])];
      return jsonResponse({ saved: options.method !== "DELETE", room_id: id });
    }
    if (path === "bookmarks")
      return jsonResponse(
        [room, otherRoom].filter((item) => saved.includes(item.id)),
      );
    if (path === "history" && !options.method) return jsonResponse(visits);
    if (path.startsWith("history") && options.method === "DELETE") {
      visits =
        path === "history"
          ? []
          : visits.filter((item) => item.id !== Number(path.split("/")[1]));
      return jsonResponse({ ok: true });
    }
    if (path.startsWith("notifications/") && options.method === "PATCH") {
      const readAt =
        path.endsWith("read_all") || JSON.parse(String(options.body)).read
          ? "2026-12-11T02:00:00Z"
          : null;
      notices = notices.map((item) =>
        path.endsWith("read_all") || item.id === Number(path.split("/")[1])
          ? { ...item, read_at: readAt }
          : item,
      );
      return jsonResponse({
        read_at: readAt,
        unread_count: notices.filter((item) => !item.read_at).length,
      });
    }
    if (url === "/api/bff/rooms") return jsonResponse([room, otherRoom]);
    if (path.startsWith("history/") && options.method === "PUT")
      return jsonResponse({ ok: true });
    throw new Error(`Unexpected request ${options.method} ${url}`);
  });
  global.fetch = fetchMock;
});
afterEach(() => {
  cleanup();
  jest.restoreAllMocks();
});

it("shares one bookmark read across cards and toggles confirmed state", async () => {
  feature(
    <>
      <BookmarkButton roomId={7} />
      <BookmarkButton roomId={8} />
    </>,
  );
  const remove = await screen.findByRole("button", {
    name: "ルームの保存を解除",
  });
  expect(remove).toHaveAttribute("aria-pressed", "true");
  await userEvent.click(remove);
  await waitFor(() => expect(saved).toEqual([]));
  await userEvent.click(
    screen.getAllByRole("button", { name: "ルームを保存" })[1],
  );
  await waitFor(() => expect(saved).toEqual([8]));
  expect(
    fetchMock.mock.calls.filter(([url]) => url.endsWith("bookmarks/ids")),
  ).toHaveLength(1);
});

it("prevents duplicate save requests and retains state on failure", async () => {
  feature(<BookmarkButton roomId={8} />);
  const button = screen.getByRole("button", { name: "ルームを保存" });
  await waitFor(() => expect(button).toBeEnabled());
  const pending = deferred<Response>();
  fetchMock.mockReturnValueOnce(pending.promise);
  fireEvent.click(button);
  fireEvent.click(button);
  expect(writes()).toHaveLength(1);
  expect(button).toBeDisabled();
  await act(async () =>
    pending.resolve(jsonResponse({ error: "offline" }, 500)),
  );
  await waitFor(() => expect(button).toBeEnabled());
  expect(button).toHaveAttribute("aria-pressed", "false");
  expect(toast.error).toHaveBeenCalled();
});

it("opens login for guest bookmarks and private navigation without private fetches", async () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  const { login } = feature(
    <>
      <BookmarkButton roomId={7} />
      <SavedRoomsLink variant="bottom" />
      <NotificationLink />
    </>,
  );
  await userEvent.click(screen.getByRole("button", { name: "ルームを保存" }));
  await userEvent.click(screen.getByRole("button", { name: "保存" }));
  await userEvent.click(screen.getByRole("button", { name: "通知" }));
  expect(login).toHaveBeenCalledTimes(3);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("opens login when a bookmark mutation discovers an expired session", async () => {
  const { login } = feature(<BookmarkButton roomId={7} />);
  await screen.findByRole("button", { name: "ルームの保存を解除" });
  fetchMock.mockResolvedValueOnce(jsonResponse({}, 401));
  await userEvent.click(
    screen.getByRole("button", { name: "ルームの保存を解除" }),
  );
  await waitFor(() => expect(login).toHaveBeenCalled());
});

it("retries bookmark loading after a network error", async () => {
  const normal = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(async (url: string, options: RequestInit) =>
    url.endsWith("bookmarks/ids")
      ? Promise.reject(new Error("offline"))
      : normal!(url, options),
  );
  feature(<BookmarkButton roomId={7} />);
  await screen.findByRole("button", { name: "保存状態を再取得" });
  fetchMock.mockImplementation(normal);
  await userEvent.click(
    screen.getByRole("button", { name: "保存状態を再取得" }),
  );
  expect(
    await screen.findByRole("button", { name: "ルームの保存を解除" }),
  ).toBeEnabled();
});

it("discards an old user response after identity changes", async () => {
  const old = deferred<Response>();
  fetchMock.mockImplementation((url: string) =>
    url.endsWith("bookmarks/ids")
      ? old.promise
      : Promise.resolve(jsonResponse({ unread_count: 1 })),
  );
  const login = jest.fn();
  const view = feature(
    <>
      <BookmarkButton roomId={7} />
      <BookmarkButton roomId={8} />
    </>,
    login,
  );
  session.mockReturnValue({ status: "authenticated", data: { userId: "2" } });
  fetchMock.mockImplementation((url: string) =>
    Promise.resolve(
      jsonResponse(
        url.endsWith("bookmarks/ids") ? { room_ids: [8] } : { unread_count: 0 },
      ),
    ),
  );
  view.rerender(
    <CommunityProvider onLoginRequired={login}>
      <BookmarkButton roomId={7} />
      <BookmarkButton roomId={8} />
    </CommunityProvider>,
  );
  await screen.findByRole("button", { name: "ルームの保存を解除" });
  await act(async () => old.resolve(jsonResponse({ room_ids: [7] })));
  expect(screen.getByRole("button", { name: "ルームを保存" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  expect(screen.getAllByRole("button")[1]).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

it("shows saved rooms and removes an unsaved card without reloading the page", async () => {
  feature(<RoomLibrary kind="bookmarks" />);
  expect(
    await screen.findByRole("article", { name: "Coffee room" }),
  ).toBeVisible();
  await userEvent.click(
    await screen.findByRole("button", { name: "ルームの保存を解除" }),
  );
  expect(
    await screen.findByText("保存したルームはまだありません"),
  ).toBeVisible();
});

it("shows a private-page login prompt to guests", async () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  const { login } = feature(<RoomLibrary kind="bookmarks" />);
  await waitFor(() => expect(login).toHaveBeenCalledTimes(1));
  await userEvent.click(screen.getByRole("button", { name: "ログイン" }));
  expect(login).toHaveBeenCalledTimes(2);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("records guest visits once per room and updates last-viewed order", () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  const view = renderUI(<RoomVisitRecorder roomId={7} />);
  expect(readGuestHistory().map((item) => item.room_id)).toEqual([7]);
  view.rerender(<RoomVisitRecorder roomId={8} />);
  expect(readGuestHistory().map((item) => item.room_id)).toEqual([8, 7]);
  view.rerender(<RoomVisitRecorder roomId={7} />);
  expect(readGuestHistory().map((item) => item.room_id)).toEqual([7, 8]);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("records authenticated visits through the BFF and reports storage/network errors", async () => {
  fetchMock.mockRejectedValueOnce(new Error("offline"));
  renderUI(<RoomVisitRecorder roomId={7} />);
  await waitFor(() => expect(toast.error).toHaveBeenCalled());
  expect(fetchMock).toHaveBeenCalledWith(
    "/api/bff/personal/history/7",
    expect.objectContaining({ method: "PUT" }),
  );
  expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
  cleanup();
  session.mockReturnValue({ status: "unauthenticated", data: null });
  localStorage.setItem(HISTORY_KEY, "invalid JSON");
  renderUI(<RoomVisitRecorder roomId={8} />);
  expect(toast.error).toHaveBeenCalledWith(
    "このブラウザに閲覧履歴を保存できませんでした。",
  );
});

it("waits for session resolution before recording a visit", () => {
  session.mockReturnValue({ status: "loading", data: null });
  renderUI(<RoomVisitRecorder roomId={7} />);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(localStorage.getItem(HISTORY_KEY)).toBeNull();
});

it("renders guest history, removes one entry and confirms clearing the rest", async () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  recordGuestVisit(7);
  recordGuestVisit(8);
  feature(<RoomLibrary kind="history" />);
  expect(
    await screen.findByRole("article", { name: "Another room" }),
  ).toBeVisible();
  await userEvent.click(
    screen.getByRole("button", { name: "Another roomの履歴を削除" }),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("article", { name: "Another room" }),
    ).not.toBeInTheDocument(),
  );
  expect(readGuestHistory().map((item) => item.room_id)).toEqual([7]);
  await userEvent.click(screen.getByRole("button", { name: "すべて削除" }));
  await userEvent.click(screen.getByRole("button", { name: "いいえ" }));
  expect(readGuestHistory()).toHaveLength(1);
  await userEvent.click(screen.getByRole("button", { name: "すべて削除" }));
  await userEvent.click(screen.getByRole("button", { name: "はい" }));
  expect(await screen.findByText("閲覧履歴はまだありません")).toBeVisible();
  expect(readGuestHistory()).toEqual([]);
});

it("deletes member history through the authenticated API", async () => {
  feature(<RoomLibrary kind="history" />);
  await screen.findByRole("article");
  await userEvent.click(
    screen.getByRole("button", { name: "Coffee roomの履歴を削除" }),
  );
  expect(await screen.findByText("閲覧履歴はまだありません")).toBeVisible();
  expect(writes().map(([url]) => url)).toContain("/api/bff/personal/history/7");
});

it("recovers a failed library request without exposing fake empty data", async () => {
  const normal = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url: string, options: RequestInit) =>
    url.endsWith("/history")
      ? Promise.reject(new Error("offline"))
      : normal!(url, options),
  );
  feature(<RoomLibrary kind="history" />);
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  expect(
    screen.queryByText("閲覧履歴はまだありません"),
  ).not.toBeInTheDocument();
  fetchMock.mockImplementation(normal);
  await userEvent.click(screen.getByRole("button", { name: "再試行" }));
  expect(await screen.findByRole("article")).toBeVisible();
});

it("validates stored history and handles storage events", async () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify([
      { room_id: 7, last_viewed_at: "2025-01-01" },
      { room_id: 7, last_viewed_at: "2026-01-01" },
      { room_id: -1, last_viewed_at: "bad" },
    ]),
  );
  expect(readGuestHistory()).toEqual([
    { room_id: 7, last_viewed_at: "2026-01-01" },
  ]);
  feature(<RoomLibrary kind="history" />);
  await screen.findByRole("article");
  localStorage.setItem(HISTORY_KEY, "[]");
  act(() =>
    window.dispatchEvent(new StorageEvent("storage", { key: HISTORY_KEY })),
  );
  expect(await screen.findByText("閲覧履歴はまだありません")).toBeVisible();
  localStorage.setItem(HISTORY_KEY, "{}");
  expect(() => readGuestHistory()).toThrow();
  act(() => removeGuestVisits());
});

it("keeps header and sidebar badges in sync after individual, unread and bulk updates", async () => {
  feature(
    <>
      <NotificationLink />
      <NotificationLink sidebar />
      <NotificationList />
      <BadgeProbe />
    </>,
  );
  await screen.findByRole("link", { name: /Coffee room/ });
  expect(
    await screen.findAllByRole("link", { name: "通知（未読1件）" }),
  ).toHaveLength(2);
  await userEvent.click(
    screen.getByRole("button", { name: "Coffee roomの通知を既読にする" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("未読件数")).toHaveTextContent("0"),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Coffee roomの通知を未読にする" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("未読件数")).toHaveTextContent("1"),
  );
  await userEvent.click(
    screen.getByRole("button", { name: "すべて既読にする" }),
  );
  await waitFor(() =>
    expect(screen.getByLabelText("未読件数")).toHaveTextContent("0"),
  );
});

it("shows notification failures and allows retry", async () => {
  const normal = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url: string, options: RequestInit) =>
    url.endsWith("/notifications")
      ? Promise.reject(new Error("offline"))
      : normal!(url, options),
  );
  feature(<NotificationList />);
  expect(await screen.findByRole("alert")).toHaveTextContent("offline");
  fetchMock.mockImplementation(normal);
  await userEvent.click(screen.getByRole("button", { name: "再試行" }));
  expect(await screen.findByText("Hello!")).toBeVisible();
  fetchMock.mockRejectedValueOnce(new Error("mutation failed"));
  await userEvent.click(
    screen.getByRole("button", { name: "Coffee roomの通知を既読にする" }),
  );
  expect(await screen.findByRole("alert")).toHaveTextContent("mutation failed");
  expect(
    screen.getByRole("button", { name: "Coffee roomの通知を既読にする" }),
  ).toBeEnabled();
});

it("paginates real notifications and handles the empty/guest states", async () => {
  const normal = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url: string, options: RequestInit) => {
    if (url.endsWith("/notifications"))
      return Promise.resolve(
        jsonResponse({
          notifications: [notification],
          unread_count: 2,
          next_cursor: 11,
        }),
      );
    if (url.endsWith("notifications?before=11"))
      return Promise.resolve(
        jsonResponse({
          notifications: [
            { ...notification, id: 10, message_preview: "Earlier message" },
          ],
          unread_count: 2,
          next_cursor: null,
        }),
      );
    return normal!(url, options);
  });
  feature(<NotificationList />);
  await screen.findByText("Hello!");
  await userEvent.click(screen.getByRole("button", { name: "さらに読み込む" }));
  expect(await screen.findByText("Earlier message")).toBeVisible();
  cleanup();
  fetchMock.mockImplementation(normal);
  notices = [];
  feature(<NotificationList />);
  expect(await screen.findByText("通知はまだありません")).toBeVisible();
  cleanup();
  session.mockReturnValue({ status: "unauthenticated", data: null });
  const { login } = feature(<NotificationList />);
  await waitFor(() => expect(login).toHaveBeenCalled());
  expect(
    screen.getByText("通知を見るにはログインしてください。"),
  ).toBeVisible();
});

it("keeps notification count errors retryable", async () => {
  const normal = fetchMock.getMockImplementation();
  fetchMock.mockImplementation((url: string, options: RequestInit) =>
    url.endsWith("unread_count")
      ? Promise.reject(new Error("count unavailable"))
      : normal!(url, options),
  );
  feature(<BadgeProbe />);
  expect(await screen.findByText("count unavailable")).toBeVisible();
  fetchMock.mockImplementation(normal);
  await userEvent.click(screen.getByRole("button", { name: "通知を更新" }));
  await waitFor(() =>
    expect(screen.getByLabelText("未読件数")).toHaveTextContent("1"),
  );
});

it("persists theme selection using the existing Mantine storage manager", async () => {
  renderUI(<ThemeToggle />);
  await userEvent.click(
    screen.getByRole("button", { name: "ダークモードに切り替え" }),
  );
  expect(document.documentElement).toHaveAttribute(
    "data-mantine-color-scheme",
    "dark",
  );
  expect(localStorage.getItem("mantine-color-scheme-value")).toBe("dark");
  await userEvent.click(
    screen.getByRole("button", { name: "ライトモードに切り替え" }),
  );
  expect(localStorage.getItem("mantine-color-scheme-value")).toBe("light");
});

// 履歴の取得待ち中に一括削除しても、遅れて返った一覧で履歴を復活させません。
it("ignores a stale guest history fetch after clearing storage", async () => {
  session.mockReturnValue({ status: "unauthenticated", data: null });
  recordGuestVisit(7);
  const old = deferred<Response>();
  fetchMock.mockReturnValueOnce(old.promise);
  feature(<RoomLibrary kind="history" />);
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  act(() => removeGuestVisits());
  expect(await screen.findByText("閲覧履歴はまだありません")).toBeVisible();
  await act(async () => old.resolve(jsonResponse([room])));
  expect(screen.queryByRole("article")).not.toBeInTheDocument();
  expect(screen.getByText("閲覧履歴はまだありません")).toBeVisible();
});
