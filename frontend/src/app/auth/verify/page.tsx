import EmailVerification from "@/app/components/EmailVerification";
export const metadata = {
  title: "メール確認 | ツナガル",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Page() {
  return <EmailVerification />;
}
