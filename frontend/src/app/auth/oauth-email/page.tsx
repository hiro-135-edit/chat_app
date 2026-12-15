import OAuthEmailSetup from "@/app/components/OAuthEmailSetup";
export const metadata = {
  title: "メール登録 | ツナガル",
  robots: { index: false, follow: false },
  referrer: "no-referrer" as const,
};
export default function Page() {
  return <OAuthEmailSetup />;
}
