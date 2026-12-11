import Image from "next/image";

export default function CommunityBanner() {
  return (
    <section className="community-hero" aria-labelledby="community-heading">
      <div className="hero-copy">
        <p className="hero-eyebrow">あなたの「好き」が、誰かとつながる。</p>
        <h1 id="community-heading">
          会話から、<span>つながる。</span>
        </h1>
        <p className="hero-description">
          好きなテーマで話したり、同じ趣味の仲間と出会えるコミュニティサービスです。
        </p>
      </div>
      <Image
        src="/illustrations/conversation.svg"
        width={430}
        height={240}
        alt=""
        className="hero-art"
        priority
      />
    </section>
  );
}
