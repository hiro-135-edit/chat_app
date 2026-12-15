import { isIP } from "node:net";

export type LoginContext = {
  ip_address?: string;
  browser: string;
  operating_system: string;
  device: string;
};
export function loginContext(headers: Headers): LoginContext {
  const ua = (headers.get("user-agent") || "").slice(0, 512);
  const browser = /Edg\//.test(ua)
    ? "Microsoft Edge"
    : /OPR\//.test(ua)
      ? "Opera"
      : /Firefox\//.test(ua)
        ? "Firefox"
        : /Chrome\//.test(ua)
          ? "Chrome"
          : /Safari\//.test(ua)
            ? "Safari"
            : "不明";
  const operating_system = /Android/.test(ua)
    ? "Android"
    : /iPhone|iPad|iPod/.test(ua)
      ? "iOS / iPadOS"
      : /Windows/.test(ua)
        ? "Windows"
        : /Macintosh|Mac OS X/.test(ua)
          ? "macOS"
          : /Linux/.test(ua)
            ? "Linux"
            : "不明";
  const device = /iPad|Tablet/.test(ua)
    ? "タブレット"
    : /Mobi|iPhone|iPod/.test(ua)
      ? "スマートフォン"
      : ua
        ? "PC またはその他"
        : "不明";
  // プロキシが必ず上書きし、直アクセスを禁止している場合だけ明示設定します。
  const trustedHeader = process.env.TRUSTED_CLIENT_IP_HEADER;
  const candidate = trustedHeader
    ? (headers.get(trustedHeader) || "").trim()
    : "";
  return {
    browser,
    operating_system,
    device,
    ...(isIP(candidate) ? { ip_address: candidate } : {}),
  };
}
