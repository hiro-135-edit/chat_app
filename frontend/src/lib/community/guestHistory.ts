export type GuestVisit = { room_id: number; last_viewed_at: string };
export const HISTORY_KEY = "tsunagaru:guest-history:v1";
export const HISTORY_EVENT = "tsunagaru:history-changed";

export function readGuestHistory(): GuestVisit[] {
  const raw = localStorage.getItem(HISTORY_KEY);
  if (!raw) return [];
  const values: unknown = JSON.parse(raw);
  if (!Array.isArray(values))
    throw new Error("閲覧履歴を読み込めませんでした。");
  const visits = new Map<number, GuestVisit>();
  for (const value of values) {
    if (
      !value ||
      !Number.isSafeInteger(value.room_id) ||
      value.room_id <= 0 ||
      typeof value.last_viewed_at !== "string" ||
      !Number.isFinite(Date.parse(value.last_viewed_at))
    )
      continue;
    const previous = visits.get(value.room_id);
    if (
      !previous ||
      Date.parse(previous.last_viewed_at) < Date.parse(value.last_viewed_at)
    )
      visits.set(value.room_id, {
        room_id: value.room_id,
        last_viewed_at: value.last_viewed_at,
      });
  }
  return [...visits.values()].sort(
    (a, b) => Date.parse(b.last_viewed_at) - Date.parse(a.last_viewed_at),
  );
}

export function recordGuestVisit(roomId: number) {
  const visits = readGuestHistory().filter((visit) => visit.room_id !== roomId);
  localStorage.setItem(
    HISTORY_KEY,
    JSON.stringify([
      { room_id: roomId, last_viewed_at: new Date().toISOString() },
      ...visits,
    ]),
  );
  window.dispatchEvent(new Event(HISTORY_EVENT));
}
export function removeGuestVisits(roomId?: number) {
  if (roomId === undefined) localStorage.removeItem(HISTORY_KEY);
  else
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify(
        readGuestHistory().filter((visit) => visit.room_id !== roomId),
      ),
    );
  window.dispatchEvent(new Event(HISTORY_EVENT));
}
