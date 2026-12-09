"use client";

import { useEffect, useRef } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useSession } from "next-auth/react";

const CHANNEL_NAME = "rulshop_single_active_tab";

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

function isLoginPage(pathname: string): boolean {
  return (
    pathname.startsWith("/auth/login") ||
    pathname.startsWith("/accessadmin/login") ||
    pathname.startsWith("/accesssuperadmin/login")
  );
}

export function useSingleActiveTab() {
  const router = useRouter();
  const pathname = usePathname() || "/";
  const searchParams = useSearchParams();
  const { data: session, status } = useSession();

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

  // Buka BroadcastChannel sekali per tab saat user login
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      !("BroadcastChannel" in window) ||
      !userId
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

      // Hanya alihkan tab lama ke halaman login jika link (URL) yang dibuka SAMA
      if (
        payload?.type === "TAB_URL_ACTIVE" &&
        payload.userId === userId &&
        payload.tabId &&
        payload.tabId !== currentTabId &&
        payload.url &&
        payload.url === currentUrlRef.current &&
        !isLoginPage(pathnameRef.current)
      ) {
        router.replace("/auth/login?reason=tab_replaced");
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
  }, [userId, router]);

  // Umumkan URL aktif tab ini setiap kali login atau pindah halaman
  useEffect(() => {
    if (!userId || !channelRef.current || isLoginPage(pathname)) {
      return;
    }

    channelRef.current.postMessage({
      type: "TAB_URL_ACTIVE",
      userId,
      tabId: getTabId(),
      url: currentUrl,
    });
  }, [userId, currentUrl, pathname]);
}
