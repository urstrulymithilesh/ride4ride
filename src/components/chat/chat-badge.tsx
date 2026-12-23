"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Unread chat count badge pinned to the dock's chat tab. Polls every
 * 30s (same cadence as the feed refresh) and refetches on any incoming
 * message over Realtime (RLS scopes events to the viewer's own
 * conversations). Zero means no badge, not a "0" badge.
 */
export function ChatBadge() {
  const [unread, setUnread] = useState(0);
  const pathname = usePathname();
  const stoppedRef = useRef(false);

  const fetchCount = useCallback(async () => {
    try {
      const res = await fetch("/api/chat/unread");
      const data = await res.json().catch(() => null);
      if (!stoppedRef.current && typeof data?.unread === "number") {
        setUnread(Math.max(0, data.unread));
      }
    } catch {
      // Offline etc: keep the last known count.
    }
  }, []);

  // Refetch on navigation + window focus: returning from a thread
  // (which advances the read mark) must clear the dot promptly —
  // the 30s poll alone left it lingering after opening/replying.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- data fetch on navigation is the intended sync
    void fetchCount();
  }, [pathname, fetchCount]);
  useEffect(() => {
    const onFocus = () => void fetchCount();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [fetchCount]);

  useEffect(() => {
    stoppedRef.current = false;
    const supabase = createClient();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial fetch on mount is the intended sync
    void fetchCount();
    const timer = window.setInterval(fetchCount, 30000);
    const channel = supabase
      .channel("chat-unread")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        fetchCount,
      )
      .subscribe();
    return () => {
      stoppedRef.current = true;
      window.clearInterval(timer);
      supabase.removeChannel(channel);
    };
  }, [fetchCount]);

  if (unread <= 0) return null;
  return (
    <span
      aria-label={`${unread} unread messages`}
      className="badge-pop pointer-events-none absolute top-[9px] right-1/2 block h-[9px] w-[9px] translate-x-[19px] rounded-full bg-white shadow-[0_1px_6px_rgba(0,0,0,0.5)] ring-1 ring-black/20"
    />
  );
}
