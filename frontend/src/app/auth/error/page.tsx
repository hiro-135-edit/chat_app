import Link from "next/link";
export default function Page() {
  return (
    <main id="main-content" className="collection-page">
      <section className="dialog-card mx-auto my-8">
        <h1 className="text-xl font-bold">ログインを完了できませんでした</h1>
        <p className="my-5 text-sm text-slate-600">
          時間をおいて再度お試しください。メールの確認途中の場合は、認証リンクから登録を完了してください。
        </p>
        <Link href="/" className="button-primary">
          ホームへ戻る
        </Link>
      </section>
    </main>
  );
}
