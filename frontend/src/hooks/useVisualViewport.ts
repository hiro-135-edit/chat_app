"use client";

import { useEffect } from "react";

// iOSなど、キーボードが画面に重なる端末でも入力欄を表示領域内に保ちます。
export function useVisualViewport() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      // ピンチズーム時はユーザーの拡大操作を優先します。
      if (viewport.scale !== 1) return;
      root.style.setProperty(
        "--visual-viewport-height",
        `${viewport.height}px`,
      );
      root.style.setProperty(
        "--visual-viewport-top",
        `${viewport.offsetTop}px`,
      );
      const focused = document.activeElement;
      const editing =
        focused instanceof HTMLElement &&
        focused.matches("input, textarea, [contenteditable='true']");
      const keyboardOpen =
        window.innerWidth < 768 &&
        editing &&
        window.innerHeight - viewport.height > 120;
      root.toggleAttribute("data-keyboard-open", keyboardOpen);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("resize", update);
    document.addEventListener("focusin", update);
    document.addEventListener("focusout", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
      document.removeEventListener("focusin", update);
      document.removeEventListener("focusout", update);
      root.style.removeProperty("--visual-viewport-height");
      root.style.removeProperty("--visual-viewport-top");
      root.removeAttribute("data-keyboard-open");
    };
  }, []);
}
