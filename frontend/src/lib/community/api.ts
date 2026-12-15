export class CommunityApiError extends Error {
  constructor(public status: number) {
    super(
      status === 401
        ? "ログインしてください。"
        : "通信に失敗しました。もう一度お試しください。",
    );
  }
}

export async function communityRequest<T>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const response = await fetch(`/api/bff/personal/${path}`, {
    ...options,
    cache: "no-store",
    headers: { "Content-Type": "application/json", ...options.headers },
  });
  if (!response.ok) throw new CommunityApiError(response.status);
  return response.json() as Promise<T>;
}
