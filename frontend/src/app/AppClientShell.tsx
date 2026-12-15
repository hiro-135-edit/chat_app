"use client";

import { useState, useEffect, useCallback } from "react";
import { useSession } from "next-auth/react";
import { usePathname } from "next/navigation";
import Header from "./components/Header";
import LoginModal from "./components/LoginModal";
import { useVisualViewport } from "@/hooks/useVisualViewport";
import { CommunityProvider } from "./components/CommunityProvider";

const AppClientShell = ({ children }: { children: React.ReactNode }) => {
  const [open, setOpen] = useState(false);
  const { status } = useSession();
  const pathname = usePathname();
  useVisualViewport();
  const requestLogin = useCallback(() => setOpen(true), []);

  useEffect(() => {
    if (status === "authenticated") setOpen(false);
  }, [status]);

  return (
    <CommunityProvider onLoginRequired={requestLogin}>
      <a href="#main-content" className="skip-link">
        本文へスキップ
      </a>
      <Header
        onLoginClick={() => status !== "authenticated" && setOpen(true)}
      />
      {status !== "authenticated" && (
        <LoginModal opened={open} onClose={() => setOpen(false)} />
      )}
      <div
        className={`app-content ${pathname === "/" ? "app-content--home" : ""}`}
      >
        {children}
      </div>
    </CommunityProvider>
  );
};

export default AppClientShell;
