"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";

const CHANNEL_NAME = "rulshop_single_active_tab";
export const TAB_LOCKED_STORAGE_KEY = "rulshop_tab_replaced_lock";
const TAB_REPLACED_LOGIN_URL = "/auth/login?reason=tab_replaced";

let cachedTabId: string | null = null;

function getTabId(): string {
  if (!cachedTabId) {
    cachedTabId =
      window.crypto?.randomUUID?.() ??
      `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  }
  return cachedTabId;
}

function normalizeUrl(pathname: string, search: string): string {
  const normalizedPath =
    pathname && pathname.length > 1
      ? pathname.replace(/\/+$/, "")
      : pathname || "/";
  return search ? `${normalizedPath}?${search}` : normalizedPath;
}

export function isAuthPage(pathname: string): boolean {
  return (
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/accessadmin/login") ||
    pathname.startsWith("/accesssuperadmin/login")
  );
}

export function isTabReplacedLocked(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(TAB_LOCKED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export function setTabReplacedLock(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(TAB_LOCKED_STORAGE_KEY, "1");
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

export function clearTabReplacedLock(): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.removeItem(TAB_LOCKED_STORAGE_KEY);
  } catch {
    // Abaikan jika sessionStorage tidak tersedia
  }
}

export function useSingleActiveTab(): boolean {
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();

  const [isLocked, setIsLocked] = useState(false);

  const userId =
    status === "authenticated" && session?.user?.id
      ? String(session.user.id)
      : "";
  const search = searchParams?.toString() || "";
  const currentUrl = normalizeUrl(pathname, search);

  const channelRef = useRef<BroadcastChannel | null>(null);
  const currentUrlRef = useRef(currentUrl);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    currentUrlRef.current = currentUrl;
    pathnameRef.current = pathname;
  }, [currentUrl, pathname]);

  // Kunci tab ini agar tidak bisa kembali ke akun lewat tombol Back / bfcache
  useEffect(() => {
    if (typeof window === "undefined") return;

    const enforceLock = () => {
      if (!isTabReplacedLocked()) return;

      const activePath = window.location.pathname || "/";
      if (isAuthPage(activePath)) {
        // Cegah tombol Back keluar dari halaman login
        if (activePath.startsWith("/auth/login")) {
          window.history.pushState(
            window.history.state,
            "",
            window.location.href,
          );
        }
        return;
      }

      setIsLocked(true);
      window.location.replace(TAB_REPLACED_LOGIN_URL);
    };

    if (isTabReplacedLocked()) {
      if (isAuthPage(pathname)) {
        if (pathname.startsWith("/auth/login")) {
          window.history.pushState(
            window.history.state,
            "",
            window.location.href,
          );
        }
      } else {
        queueMicrotask(() => setIsLocked(true));
        window.location.replace(TAB_REPLACED_LOGIN_URL);
      }
    }

    const handlePopState = () => {
      if (!isTabReplacedLocked()) return;

      const activePath = window.location.pathname || "/";
      if (activePath.startsWith("/auth/login")) {
        window.history.pushState(
          window.history.state,
          "",
          TAB_REPLACED_LOGIN_URL,
        );
        return;
      }

      if (!isAuthPage(activePath)) {
        setIsLocked(true);
        window.location.replace(TAB_REPLACED_LOGIN_URL);
      }
    };

    const handlePageShow = () => {
      enforceLock();
    };

    window.addEventListener("popstate", handlePopState);
    window.addEventListener("pageshow", handlePageShow);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      window.removeEventListener("pageshow", handlePageShow);
    };
  }, [pathname]);

  // Buka BroadcastChannel sekali per tab saat user login dan tab tidak terkunci
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("BroadcastChannel" in window) ||
      !userId ||
      isTabReplacedLocked()
    ) {
      return;
    }

    const currentTabId = getTabId();
    const channel = new BroadcastChannel(CHANNEL_NAME);
    channelRef.current = channel;

    const handleMessage = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        userId?: string;
        tabId?: string;
        url?: string;
      };

      // Hanya kunci & alihkan tab lama ke halaman login jika link (URL) yang dibuka SAMA
      if (
        payload?.type === "TAB_URL_ACTIVE" &&
        payload.userId === userId &&
        payload.tabId &&
        payload.tabId !== currentTabId &&
        payload.url &&
        payload.url === currentUrlRef.current &&
        !isAuthPage(pathnameRef.current)
      ) {
        setTabReplacedLock();
        setIsLocked(true);
        window.location.replace(TAB_REPLACED_LOGIN_URL);
      }
    };

    channel.addEventListener("message", handleMessage);

    return () => {
      channel.removeEventListener("message", handleMessage);
      channel.close();
      if (channelRef.current === channel) {
        channelRef.current = null;
      }
    };
  }, [userId]);

  // Umumkan URL aktif tab ini setiap kali login atau pindah halaman (jika tab tidak terkunci)
  useEffect(() => {
    if (
      !userId ||
      !channelRef.current ||
      isAuthPage(pathname) ||
      isTabReplacedLocked()
    ) {
      return;
    }

    channelRef.current.postMessage({
      type: "TAB_URL_ACTIVE",
      userId,
      tabId: getTabId(),
      url: currentUrl,
    });
  }, [userId, currentUrl, pathname]);

  return isLocked && !isAuthPage(pathname);
}
