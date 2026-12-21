"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/profile/avatar";
import { HailPersonIcon } from "@/components/places/search-icons";
import { CAR_GLYPH_PATH } from "@/lib/marker-art";
import { formatActiveAgo, formatPostedAt } from "@/lib/utils/format";

export interface ChatListItem {
  id: string;
  ride_id: string | null;
  participant_one: string;
  participant_two: string;
  created_at: string;
  otherId: string;
  otherName: string;
  otherGender: string | null;
  rideType: "offer" | "get" | null;
  lastBody: string | null;
  lastHasImage: boolean;
  lastAt: string | null;
  lastMine: boolean;
  unread: number;
}

/** Car glyph — same path/viewBox as the dock's car tab. */
function CarIcon() {
  return (
    <svg
      width="24"
      height="20"
      viewBox="113 26 593 424"
      fill="none"
      aria-hidden="true"
    >
      <path fill="currentColor" fillRule="evenodd" d={CAR_GLYPH_PATH} />
    </svg>
  );
}

/**
 * Chat inbox list. Server supplies the initial snapshot; this subscribes
 * to new conversations + messages and refreshes (debounced) so a new
 * chat appears without a manual reload.
 */
export function ChatList({
  items,
  currentUserId,
  emptyState,
}: {
  items: ChatListItem[];
  currentUserId: string;
  /** Shown instead of the filtered-empty text (e.g. zero conversations
   *  at all, or a load error) — the category tabs stay pinned above it. */
  emptyState?: ReactNode;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  const [filter, setFilter] = useState<"all" | "get" | "offer">("all");

  // Restore inbox scroll after returning from a thread (session-only).
  useEffect(() => {
    try {
      const saved = Number(sessionStorage.getItem("ride4ride:chatlist-scroll"));
      if (saved > 0) {
        requestAnimationFrame(() => window.scrollTo(0, saved));
      }
    } catch {
      // Storage unavailable: scrolling starts at the top, as before.
    }
  }, []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const refresh = () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        router.refresh();
      }, 800);
    };
    const channel = supabase
      .channel("chat-list")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "conversations" },
        refresh,
      )
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "messages" },
        refresh,
      )
      .subscribe();
    const onFocus = () => router.refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [supabase, router, currentUserId]);

  // Last activity first.
  const sorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        const at = a.lastAt ?? a.created_at;
        const bt = b.lastAt ?? b.created_at;
        return bt.localeCompare(at);
      }),
    [items],
  );

  // Unknown-type chats (ride deleted outright) live in the hail
  // bucket only — never duplicated across both tabs.
  const visible = sorted.filter(
    (c) =>
      filter === "all" ||
      c.rideType === filter ||
      (c.rideType === null && filter === "get"),
  );
  const hailCount = items.filter(
    (c) => c.rideType === "get" || c.rideType === null,
  ).length;
  const carCount = items.filter((c) => c.rideType === "offer").length;

  return (
    <>
      <div
        className="liquid-glass sticky top-3 z-30 mt-3 flex items-center gap-1 rounded-[20px] p-1"
        role="group"
        aria-label="Filter chats"
      >
        {(
          [
            {
              id: "all",
              count: items.length,
              icon: <span className="text-sm font-medium">All</span>,
            },
            { id: "get", count: hailCount, icon: <HailPersonIcon height={18} /> },
            { id: "offer", count: carCount, icon: <CarIcon /> },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            aria-pressed={filter === tab.id}
            aria-label={
              tab.id === "all"
                ? "All chats"
                : tab.id === "get"
                  ? "Need ride chats"
                  : "Ride available chats"
            }
            className={`flex min-h-10 flex-1 items-center justify-center gap-1.5 rounded-[16px] text-sm font-medium transition-colors ${
              filter === tab.id
                ? "bg-primary text-black"
                : "text-muted hover:bg-white/10 hover:text-content"
            }`}
          >
            {tab.icon}
            <span
              className={`text-xs tabular-nums ${
                filter === tab.id ? "text-black/60" : "text-faint"
              }`}
            >
              {tab.count}
            </span>
          </button>
        ))}
      </div>
      {visible.length === 0 && items.length === 0 && emptyState
        ? emptyState
        : visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-faint" role="status">
          {filter === "get"
            ? "No chats where you need a ride."
            : filter === "offer"
              ? "No chats where you offer a ride."
              : "No conversations yet."}
        </p>
      ) : null}
    <ul className="reveal-list mt-4 flex flex-col gap-2">
      {visible.map((c) => {
        const when = c.lastAt ? (formatActiveAgo(c.lastAt) ?? formatPostedAt(c.lastAt)) : null;
        return (
          <li
            key={c.id}
            className="card flex min-h-11 items-center gap-0 !p-3 transition-colors hover:bg-white/5"
          >
            <Link
              href={`/chat/${c.id}`}
              onClick={() => {
                try {
                  sessionStorage.setItem(
                    "ride4ride:chatlist-scroll",
                    String(window.scrollY),
                  );
                } catch {
                  // See restore effect: never block navigation on this.
                }
              }}
              className="flex min-w-0 flex-1 items-center justify-between gap-3"
            >
              <Avatar gender={c.otherGender} size={44} alt={c.otherName} />
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-content">
                    {c.otherName}
                  </p>
                  {when ? (
                    <span className="shrink-0 text-[11px] text-faint">{when}</span>
                  ) : null}
                </div>
                {c.unread > 0 ? (
                  <p className="mt-0.5 flex items-center gap-1.5 text-[13px] font-medium text-primary">
                    <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                    {c.unread === 1 ? "New Message" : "New Messages"}
                  </p>
                ) : null}
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {c.unread > 0 ? (
                  <span
                    aria-label={`${c.unread} unread messages`}
                    className="flex h-[20px] min-w-[20px] items-center justify-center rounded-full bg-primary px-1.5 text-[11px] font-bold leading-none text-black tabular-nums"
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </span>
                ) : null}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
    </>
  );
}
