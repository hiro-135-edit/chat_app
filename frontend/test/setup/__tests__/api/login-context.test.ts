// 接続元IPは信頼するヘッダーを明示した時だけ採用し、転送チェーンや偽装値を拒否します。
import { loginContext } from "@/lib/auth/requestContext";
afterEach(() => {
  delete process.env.TRUSTED_CLIENT_IP_HEADER;
});
it.each([
  [
    "Mozilla Windows Chrome/120 Edg/120",
    "Microsoft Edge",
    "Windows",
    "PC またはその他",
  ],
  ["Mozilla Android Mobile Chrome/120", "Chrome", "Android", "スマートフォン"],
  ["Mozilla iPad Safari/600", "Safari", "iOS / iPadOS", "タブレット"],
  ["Mozilla Macintosh Firefox/100", "Firefox", "macOS", "PC またはその他"],
  ["Mozilla Linux OPR/60", "Opera", "Linux", "PC またはその他"],
  ["", "不明", "不明", "不明"],
])("describes estimated UA %s", (ua, browser, os, device) => {
  expect(loginContext(new Headers({ "user-agent": ua }))).toEqual({
    browser,
    operating_system: os,
    device,
  });
});
it("ignores arbitrary client IP headers by default", () => {
  delete process.env.TRUSTED_CLIENT_IP_HEADER;
  expect(
    loginContext(new Headers({ "x-forwarded-for": "203.0.113.1" })).ip_address,
  ).toBeUndefined();
});
it.each(["203.0.113.1", "2001:db8::1", "203.0.113.1, 127.0.0.1", "forged", ""])(
  "validates explicitly trusted single IP %s",
  (ip) => {
    process.env.TRUSTED_CLIENT_IP_HEADER = "x-trusted-ip";
    expect(loginContext(new Headers({ "x-trusted-ip": ip })).ip_address).toBe(
      ["203.0.113.1", "2001:db8::1"].includes(ip) ? ip : undefined,
    );
  },
);
