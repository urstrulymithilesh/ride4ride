"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { Avatar } from "@/components/profile/avatar";
import { HailPersonIcon } from "@/components/places/search-icons";
import { CAR_GLYPH_PATH } from "@/lib/marker-art";
import { formatActiveAgo, formatPostedAt } from "@/lib/utils/format";
import { deleteConversationForMe } from "@/app/chat/actions";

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
  emptyState,
}: {
  items: ChatListItem[];
  /** Shown instead of the empty text (e.g. zero conversations at
   *  all, or a load error). */
  emptyState?: ReactNode;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

  // Swipe-left-to-delete: drag a row left to reveal its red delete
  // zone; past the threshold it snaps open, releasing short springs
  // it shut. Vertical page scroll stays native via touch-action pan-y.
  const [openId, setOpenId] = useState<string | null>(null);
  const [drag, setDrag] = useState<{
    id: string;
    dx: number;
    startX: number;
    base: number;
    moved: boolean;
  } | null>(null);
  const suppressClickRef = useRef(false);
  // Scrolling the inbox closes any open swipe row.
  useEffect(() => {
    if (!openId) return;
    const close = () => setOpenId(null);
    window.addEventListener("scroll", close, { passive: true });
    return () => window.removeEventListener("scroll", close);
  }, [openId]);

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
  }, [supabase, router]);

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
        // Unopened received messages: name goes bold, preview unmutes,
        // and the unread count shows left of the time. (Icon and time
        // stay muted; lastMine rows are never unread — I saw
        // everything before my own reply.)
        const isUnread = !c.lastMine && c.unread > 0;
        // Icon shows the OTHER person's role: they want a ride (hail)
        // when they own a 'get' post or started on an 'offer' post;
        // otherwise they're driving (car). Flips by viewer by design.
        const otherWantsRide = c.rideType
          ? c.otherIsOwner
            ? c.rideType === "get"
            : c.rideType === "offer"
          : true;
        // Delete-icon reveal amount (0 closed → 1 fully swiped): the
        // icon only exists visually while swiping/open, never at rest.
        const reveal =
          drag?.id === c.id
            ? Math.min(1, Math.abs(drag.dx) / 88)
            : openId === c.id
              ? 1
              : 0;
        return (
          <li key={c.id} className="relative overflow-hidden rounded-2xl">
            {/* Red delete zone revealed by swiping the row left. */}
            <form
              action={deleteConversationForMe}
              className="absolute inset-y-0 right-0 w-[104px]"
              style={{
                opacity: reveal,
                pointerEvents: reveal > 0.05 ? "auto" : "none",
                transition:
                  drag?.id === c.id
                    ? "none"
                    : "opacity 200ms cubic-bezier(0.22,1,0.36,1)",
              }}
              inert={reveal === 0}
            >
              <input type="hidden" name="conversationId" value={c.id} />
              <button
                type="submit"
                aria-label={`Delete conversation with ${c.otherName}`}
                className="flex h-full w-full items-center justify-center bg-transparent text-danger transition-colors duration-75 active:bg-danger/15 touch-manipulation [-webkit-tap-highlight-color:transparent]"
              >
                <svg
                  width="32"
                  height="32"
                  style={{ transform: `scale(${0.7 + 0.3 * reveal})` }}
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M4 7h16" />
                  <path d="M10 11v6M14 11v6" />
                  <path d="M6 7l1 13h10l1-13" />
                  <path d="M9 7V4h6v3" />
                </svg>
              </button>
            </form>
            <div
              className="relative z-10"
              style={{
                touchAction: "pan-y",
                transform: `translateX(${
                  drag?.id === c.id ? drag.dx : openId === c.id ? -88 : 0
                }px)`,
                transition:
                  drag?.id === c.id
                    ? "none"
                    : "transform 260ms cubic-bezier(0.22,1,0.36,1)",
              }}
              onPointerDown={(e) => {
                if (e.pointerType === "mouse" && e.button !== 0) return;
                const id = c.id;
                const startX = e.clientX;
                const base = openId === id ? -88 : 0;
                let dx = base;
                let moved = false;
                setDrag({ id, dx, startX, base, moved });
                // Window listeners (not setPointerCapture, which would
                // retarget the ensuing click away from the Link).
                const onMove = (me: PointerEvent) => {
                  const delta = me.clientX - startX;
                  dx = Math.min(0, Math.max(-104, base + delta));
                  moved = moved || Math.abs(delta) > 8;
                  setDrag({ id, dx, startX, base, moved });
                };
                const onDone = () => {
                  window.removeEventListener("pointermove", onMove);
                  window.removeEventListener("pointerup", onDone);
                  window.removeEventListener("pointercancel", onDone);
                  if (moved) {
                    suppressClickRef.current = true;
                    setOpenId(dx < -56 ? id : null);
                  }
                  setDrag(null);
                };
                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onDone);
                window.addEventListener("pointercancel", onDone);
              }}
            >
            {/* One pressable surface for the WHOLE row (icon column,
                gap, and card): touch-manipulation removes the tap
                delay; active states land instantly (75ms). */}
            <Link
              href={`/chat/${c.id}`}
              onClick={(e) => {
                if (suppressClickRef.current) {
                  suppressClickRef.current = false;
                  e.preventDefault();
                  return;
                }
                if (openId === c.id) {
                  setOpenId(null);
                  e.preventDefault();
                  return;
                }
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
                className="flex shrink-0 items-center self-stretch text-muted"
              >
                {otherWantsRide ? (
                  <HailPersonIcon height={20} />
                ) : (
                  <CarIcon />
                )}
              </span>
              <span
                className="card flex min-h-11 min-w-0 flex-1 items-center justify-between gap-1.5 !p-3 transition-colors duration-75 group-hover:bg-white/5 group-active:bg-white/10"
              >
                <Avatar gender={c.otherGender} size={44} alt={c.otherName} />
                <div className="min-w-0 flex-1">
                  <p
                    className={`truncate text-sm text-content ${
                      isUnread ? "font-bold" : "font-normal"
                    }`}
                  >
                    {c.otherName}
                  </p>
                  {c.lastBody || c.lastHasImage ? (
                    <p
                      className={`mt-0.5 truncate text-[10.5px] ${
                        isUnread ? "text-content" : "text-muted"
                      }`}
                    >
                      {c.lastMine ? "You: " : ""}
                      {c.lastBody ?? "Photo"}
                    </p>
                  ) : null}
                </div>
                {isUnread ? (
                  <span
                    aria-label={`${c.unread} unread messages`}
                    className={`flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-white text-[10px] font-semibold leading-none text-black tabular-nums ${
                      c.unread < 10 ? "aspect-square px-0" : "px-1.5"
                    }`}
                  >
                    {c.unread > 99 ? "99+" : c.unread}
                  </span>
                ) : null}
                {when ? (
                  <span className="shrink-0 text-[11px] text-faint">
                    {when}
                  </span>
                ) : null}
              </span>
            </Link>
            </div>
          </li>
        );
      })}
    </ul>
    </>
  );
}
