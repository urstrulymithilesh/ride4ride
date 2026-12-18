"use client";

import Link from "next/link";
import { useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { formatActiveAgo, formatPostedAt } from "@/lib/utils/format";

export interface ChatListItem {
  id: string;
  ride_id: string | null;
  participant_one: string;
  participant_two: string;
  created_at: string;
  otherId: string;
  otherName: string;
  routeLabel: string | null;
  lastBody: string | null;
  lastHasImage: boolean;
  lastAt: string | null;
  lastMine: boolean;
  unread: number;
}

function previewText(item: ChatListItem): string | null {
  if (!item.lastAt) return null;
  if (item.lastBody?.trim()) {
    const prefix = item.lastMine ? "You: " : "";
    return `${prefix}${item.lastBody.trim()}`;
  }
  if (item.lastHasImage) return item.lastMine ? "You sent an image" : "Sent an image";
  return null;
}

/**
 * Chat inbox list. Server supplies the initial snapshot; this subscribes
 * to new conversations + messages and refreshes (debounced) so a new
 * chat appears without a manual reload.
 */
export function ChatList({
  items,
  currentUserId,
}: {
  items: ChatListItem[];
  currentUserId: string;
}) {
  const router = useRouter();
  const supabase = useMemo(() => createClient(), []);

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

  // Sort by last activity, falling back to conversation creation.
  const sorted = useMemo(
    () =>
      [...items].sort((a, b) => {
        const at = a.lastAt ?? a.created_at;
        const bt = b.lastAt ?? b.created_at;
        return bt.localeCompare(at);
      }),
    [items],
  );

  return (
    <ul className="reveal-list mt-4 flex flex-col gap-2">
      {sorted.map((c) => {
        const preview = previewText(c);
        const when = c.lastAt ? (formatActiveAgo(c.lastAt) ?? formatPostedAt(c.lastAt)) : null;
        return (
          <li key={c.id}>
            <Link
              href={`/chat/${c.id}`}
              className="card flex min-h-11 items-center justify-between gap-3 !p-3"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-2">
                  <p className="truncate text-sm font-semibold text-content">{c.otherName}</p>
                  {when ? (
                    <span className="shrink-0 text-[11px] text-faint">{when}</span>
                  ) : null}
                </div>
                {c.routeLabel ? (
                  <p className="truncate text-[13px] text-muted">{c.routeLabel}</p>
                ) : null}
                {preview ? (
                  <p className="mt-0.5 truncate text-[13px] text-muted">{preview}</p>
                ) : (
                  <p className="mt-0.5 truncate text-[13px] text-faint">No messages yet. Say hello.</p>
                )}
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
                <span aria-hidden="true" className="text-faint">→</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
