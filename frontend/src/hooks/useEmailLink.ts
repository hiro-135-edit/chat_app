"use client";
import { useEffect, useState, useRef } from "react";

export function useEmailLink() {
  const [link, setLink] = useState({
    token: "",
    purpose: "",
    ready: false,
    version: 0,
  });
  const read = useRef(false);

  useEffect(() => {
    function readLink() {
      const params = new URLSearchParams(window.location.hash.slice(1));
      setLink((previous) => ({
        token: params.get("token") || "",
        purpose: params.get("purpose") || "",
        ready: true,
        version: previous.version + 1,
      }));
      // トークンをブラウザ履歴に残さず、この画面のメモリ内でのみ保持します。
      window.history.replaceState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    }

    if (!read.current) {
      read.current = true;
      readLink();
    }
    // 同じタブで次のメールを開くと、ページ遷移せずフラグメントだけが変わります。
    window.addEventListener("hashchange", readLink);
    return () => window.removeEventListener("hashchange", readLink);
  }, []);

  return link;
}
