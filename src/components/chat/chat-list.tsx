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
  /** Other party owns the post (vs. started the chat). */
  otherIsOwner: boolean;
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
      width="28"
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
  /** Shown instead of the empty text (e.g. zero conversations at
   *  all, or a load error). */
  emptyState?: ReactNode;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);
  // Conversations with a just-arrived message (realtime), so the
  // blink/bright-icon state lands instantly — not just after the
  // debounced server refresh recomputes unread counts.
  const [liveUnreadIds, setLiveUnreadIds] = useState<Set<string>>(new Set());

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
        (payload) => {
          const row = payload.new as
            | { sender_id?: string; conversation_id?: string }
            | undefined;
          if (
            row?.conversation_id &&
            row.sender_id &&
            row.sender_id !== currentUserId
          ) {
            const convoId = row.conversation_id;
            setLiveUnreadIds((prev) => {
              if (prev.has(convoId)) return prev;
              const next = new Set(prev);
              next.add(convoId);
              return next;
            });
          }
          refresh();
        },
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

  // Drop live-unread marks the server now reports as read (opened
  // in another tab/window), so the blink falls back on its own.
  // Render-phase adjustment (React's derived-state pattern): runs
  // whenever the server snapshot changes, before commit.
  const [prevItems, setPrevItems] = useState(items);
  if (items !== prevItems) {
    setPrevItems(items);
    setLiveUnreadIds((prev) => {
      const next = new Set(
        [...prev].filter((id) =>
          items.some((c) => c.id === id && c.unread > 0),
        ),
      );
      return next.size === prev.size ? prev : next;
    });
  }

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

  const visible = sorted;

  return (
    <>
      {visible.length === 0 && items.length === 0 && emptyState
        ? emptyState
        : visible.length === 0 ? (
        <p className="py-8 text-center text-sm text-faint" role="status">
          No conversations yet.
        </p>
      ) : null}
    <ul className="reveal-list mt-4 flex flex-col gap-2">
      {visible.map((c) => {
        const when = c.lastAt ? (formatActiveAgo(c.lastAt) ?? formatPostedAt(c.lastAt)) : null;
        // lastMine ⇒ I replied last, so everything before it was seen
        // when I opened the thread to reply — never unread.
        const isUnread =
          !c.lastMine && (c.unread > 0 || liveUnreadIds.has(c.id));
        // Icon shows the OTHER person's role: they want a ride (hail)
        // when they own a 'get' post or started on an 'offer' post;
        // otherwise they're driving (car). Flips by viewer by design.
        const otherWantsRide = c.rideType
          ? c.otherIsOwner
            ? c.rideType === "get"
            : c.rideType === "offer"
          : true;
        return (
          <li key={c.id}>
            {/* One pressable surface for the WHOLE row (icon column,
                gap, and card): touch-manipulation removes the tap
                delay; active states land instantly (75ms). */}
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
              className="group flex min-w-0 items-center gap-3 touch-manipulation transition-transform duration-75 ease-out active:scale-[0.99] [-webkit-tap-highlight-color:transparent]"
            >
              <span
                aria-hidden="true"
                className={`flex shrink-0 items-center self-stretch ${
                  isUnread ? "text-content" : "text-muted"
                }`}
              >
                {otherWantsRide ? (
                  <HailPersonIcon height={20} />
                ) : (
                  <CarIcon />
                )}
              </span>
              <span
                className={`card flex min-h-11 min-w-0 flex-1 items-center justify-between gap-1.5 !p-3 transition-colors duration-75 group-hover:bg-white/5 group-active:bg-white/10 ${
                  isUnread ? "unread-blink" : ""
                }`}
              >
                <Avatar gender={c.otherGender} size={44} alt={c.otherName} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-content">
                    {c.otherName}
                  </p>
                  {c.lastBody || c.lastHasImage ? (
                    <p className="mt-0.5 truncate text-[10.5px] text-muted">
                      {c.lastMine ? "You: " : ""}
                      {c.lastBody ?? "Photo"}
                    </p>
                  ) : null}
                </div>
                {when ? (
                  <span
                    className={`shrink-0 text-[11px] ${
                      isUnread ? "text-content" : "text-faint"
                    }`}
                  >
                    {when}
                  </span>
                ) : null}
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
    </>
  );
}
