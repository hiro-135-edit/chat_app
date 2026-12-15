"use client";
import { useComputedColorScheme, useMantineColorScheme } from "@mantine/core";
import { useEffect, useState } from "react";
import { Moon, Sun } from "lucide-react";

export default function ThemeToggle({
  sidebar = false,
}: {
  sidebar?: boolean;
}) {
  const scheme = useComputedColorScheme("light", {
    getInitialValueInEffect: true,
  });
  const { setColorScheme } = useMantineColorScheme();
  // 保存されたテーマは描画前にCSSへ反映し、ボタンの初回HTMLはSSRと揃えます。
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const dark = mounted && scheme === "dark";
  const label = dark ? "ライトモードに切り替え" : "ダークモードに切り替え";
  return (
    <button
      type="button"
      className={
        sidebar ? "sidebar-link theme-toggle" : "button-secondary theme-toggle"
      }
      aria-label={label}
      title={label}
      disabled={!mounted}
      onClick={() => setColorScheme(dark ? "light" : "dark")}
    >
      {dark ? (
        <Sun size={22} aria-hidden="true" />
      ) : (
        <Moon size={22} aria-hidden="true" />
      )}
      <span className={sidebar ? "sidebar-label" : undefined}>
        {dark ? "ライトモード" : "ダークモード"}
      </span>
    </button>
  );
}
