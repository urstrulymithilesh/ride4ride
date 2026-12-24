"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { revokeAutoReveal, sendMessage } from "@/app/chat/actions";
import {
  CHAT_BUCKET,
  extForMime,
  validateImageFile,
  MAX_MESSAGE_LENGTH,
  PROMPT_CLOSING,
  PROMPT_NO,
  PROMPT_OFFER_OWNER,
  PROMPT_YES,
} from "@/lib/chat";
import { ChatImage } from "@/components/chat/chat-image";
import { liquidPressMove } from "@/lib/liquid-press";
import type {
  Message,
  MessageReaction,
} from "@/types";

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((startOfDay(now) - startOfDay(d)) / 86400000);
  if (diff <= 0) return "Today";
  if (diff === 1) return "Yesterday";
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function timeLabel(iso: string): string {
  const d = new Date(iso);
  const h24 = d.getHours();
  const suffix = h24 < 12 ? "am" : "pm";
  return `${h24 % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${suffix}`;
}

const URL_RE = /((?:https?:\/\/|www\.)[^\s<]+)/g;

/** Render a message body with http(s)/www links turned into anchors.
 *  Text stays React-escaped; trailing sentence punctuation is kept
 *  outside the href so "see ride4ride.com." doesn't link the dot. */
function renderBody(body: string, mine: boolean) {
  const linkClass = mine
    ? "underline underline-offset-2"
    : "text-primary underline underline-offset-2";
  return body.split(URL_RE).map((part, i) => {
    if (!/^(https?:\/\/|www\.)/.test(part)) return <span key={i}>{part}</span>;
    const trailing = /[.,;:!?]+$/.exec(part)?.[0] ?? "";
    const url = trailing ? part.slice(0, -trailing.length) : part;
    const href = url.startsWith("www.") ? `https://${url}` : url;
    return (
      <span key={i}>
        <a
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          className={linkClass}
        >
          {url}
        </a>
        {trailing}
      </span>
    );
  });
}

export function ChatThread({
  conversationId,
  currentUserId,
  otherUserId,
  otherName,
  initialMessages,
  initialReactions = [],
  initialHasOlder = false,
  blocked = false,
  initialSelfReadAt = null,
  initialPeerReadAt = null,
  initialDraft = "",
  topContent,
  rideType = null,
  viewerIsOwner = false,
}: {
  conversationId: string;
  currentUserId: string;
  otherUserId: string;
  /** Other participant's display name. */
  otherName: string;
  initialMessages: Message[];
  /** Reactions on the initial page (0039). */
  initialReactions?: MessageReaction[];
  /** True when the initial page filled its cap — older history may exist. */
  initialHasOlder?: boolean;
  /** I blocked the peer: composer is replaced, sends would fail in RLS. */
  blocked?: boolean;
  /** My read mark before this visit; drives the "New messages" divider. */
  initialSelfReadAt?: string | null;
  /** Peer's last_read_at at page load (0036). Drives "Seen". */
  initialPeerReadAt?: string | null;
  /** Prefill from the pin sheet (?draft=) so a typed message survives. */
  initialDraft?: string;
  /** Safety/reveal panels rendered at the top of the scroll area. */
  topContent?: ReactNode;
  /** Ride kind; the prompt gate applies to 'get' rides only. */
  rideType?: "get" | "offer" | null;
  /** Viewer is the ride owner (user0); the other party started the chat. */
  viewerIsOwner?: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const router = useRouter();
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [text, setText] = useState(initialDraft);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  /** Optimistic temp message ids awaiting server ack (rendered dimmed). */
  const [pendingIds, setPendingIds] = useState<Set<string>>(new Set());
  /** Temp optimistic messages by id, for realtime-echo dedupe. */
  const pendingTempsRef = useRef<Map<string, Message>>(new Map());
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(initialPeerReadAt);
  const [peerTyping, setPeerTyping] = useState(false);
  const [hasOlder, setHasOlder] = useState(initialHasOlder);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [reactions, setReactions] = useState<MessageReaction[]>(initialReactions);
  const [menuForId, setMenuForId] = useState<string | null>(null);
  const [menuFlipped, setMenuFlipped] = useState(false);
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
  const [revealAll, setRevealAll] = useState(0);
  const revealDragRef = useRef<{
    x: number;
    y: number;
    dx: number;
    lastY: number;
    /** Smoothed scroll velocity (px/ms) of the current vertical drag. */
    vel: number;
    lastT: number;
    /** Whether this drag engaged vertical scrolling (vs. timestamp reveal). */
    scrolled: boolean;
  } | null>(null);
  const scrollAnimRef = useRef<number | null>(null);
  /** Desired scrollTop while dragging; the rAF loop eases toward it. */
  const scrollTargetRef = useRef<number | null>(null);
  const scrollReducedRef = useRef(false);
  const swipeStartRef = useRef<{ id: string; x: number; y: number } | null>(null);
  const lastTapRef = useRef<{ id: string; time: number } | null>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
    };
  }, []);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [unreadBelow, setUnreadBelow] = useState(0);
  const [scrolledUp, setScrolledUp] = useState(false);
  const draftKey = `ride4ride:draft:${conversationId}`;
  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pinnedPad, setPinnedPad] = useState(0);

  // The header/reveal overlay (#pinned-top, rendered by the page)
  // floats over this scroller: pad the scroller's top by its
  // measured height so the first content rests below it, while
  // messages scroll underneath when scrolling. -16 accounts for
  // the page's pt-4 already above the scroller; +2 breathing room.
  useEffect(() => {
    const el = document.getElementById("pinned-top");
    if (!el) return;
    const update = () => setPinnedPad(Math.max(0, el.offsetHeight - 14));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // The composer floats over the scroller's bottom the same way:
  // pad the scroller's bottom by the composer's measured height so
  // the last message rests above it while older ones scroll under.
  const composerRef = useRef<HTMLDivElement>(null);
  const [composerPad, setComposerPad] = useState(0);
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    const update = () => setComposerPad(el.offsetHeight);
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Shrink each text bubble to its longest *wrapped* line (the way
  // iMessage/Instagram size bubbles): measure line rects at natural
  // width, then set the wrapper to longest line + bubble padding
  // (12px×2) + border (1px×2). Resetting width first keeps the
  // measurement stable across resizes. Text bubbles only.
  useEffect(() => {
    const measure = () => {
      const root = scrollRef.current;
      if (!root) return;
      const contents = root.querySelectorAll<HTMLElement>(
        "[data-bubble-content]",
      );
      const pairs: { wrap: HTMLElement; content: HTMLElement }[] = [];
      contents.forEach((content) => {
        const wrap = content.closest<HTMLElement>("[data-bubble-wrap]");
        if (!wrap) return;
        wrap.style.width = "";
        pairs.push({ wrap, content });
      });
      for (const { wrap, content } of pairs) {
        let maxW = 0;
        // Measure only real bubble text — not the hidden timestamp
        // span, whose width was inflating short bubbles.
        const walker = document.createTreeWalker(
          content,
          NodeFilter.SHOW_TEXT,
          {
            acceptNode: (node: Node) =>
              node.parentElement?.closest("[data-bubble-timestamp]")
                ? NodeFilter.FILTER_REJECT
                : NodeFilter.FILTER_ACCEPT,
          },
        );
        let textNode: Node | null;
        while ((textNode = walker.nextNode())) {
          const range = document.createRange();
          range.selectNodeContents(textNode);
          for (const rect of range.getClientRects()) {
            if (rect.width > maxW) maxW = rect.width;
          }
        }
        if (maxW > 0) wrap.style.width = `${Math.ceil(maxW) + 26}px`;
      }
    };
    const raf = requestAnimationFrame(measure);
    void document.fonts?.ready.then(() => measure());
    const onResize = () => requestAnimationFrame(measure);
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [messages]);

  const stickRef = useRef(true);
  /** Composer focused: list defaults to the end (unless scrolled away). */
  const composerFocusedRef = useRef(false);
  /** User deliberately scrolled away while focused — don't yank back. */
  const userScrolledAwayRef = useRef(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const typingChannelRef =
    useRef<ReturnType<typeof supabase.channel> | null>(null);

  // Composer auto-grow (single-line → up to 128px, then scrolls).
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }, [text]);
  const typingReadyRef = useRef(false);
  const lastTypingSentRef = useRef(0);
  const peerTypingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Append helper that de-dupes by id (own send + realtime echo).
  const addMessage = useCallback(
    (m: Message) => {
      setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
      // Scrolled up reading history: count what's arriving below
      // instead of yanking the viewport down (the stick rule).
      if (!stickRef.current && m.sender_id !== currentUserId) {
        setUnreadBelow((n) => n + 1);
      }
    },
    [currentUserId],
  );

  const removeMessage = useCallback((id: string) => {
    setMessages((prev) => prev.filter((x) => x.id !== id));
  }, []);

  // Per-conversation draft on THIS device only (localStorage): survives
  // navigating away/back, never leaves the browser, clears on send.
  // A pin-sheet ?draft= wins over a stored one when both exist.
  useEffect(() => {
    let raf = 0;
    try {
      const stored = localStorage.getItem(draftKey);
      if (stored) {
        raf = requestAnimationFrame(() => {
          setText((prev) => (prev ? prev : stored.slice(0, MAX_MESSAGE_LENGTH)));
        });
      }
    } catch {
      // Private mode / quota: drafts are a nicety, never an error.
    }
    return () => cancelAnimationFrame(raf);
    // Mount only: conversationId is fixed for this thread instance.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    try {
      if (text) localStorage.setItem(draftKey, text.slice(0, MAX_MESSAGE_LENGTH));
      else localStorage.removeItem(draftKey);
    } catch {
      // See above: never surface storage failures in chat.
    }
  }, [text, draftKey]);

  // Local thumbnails for the picked images. Object URLs are derived
  // (memo) and revoked on change/unmount so blobs don't leak.
  const previewUrls = useMemo(
    () => files.map((f) => URL.createObjectURL(f)),
    [files],
  );
  useEffect(() => {
    return () => {
      previewUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [previewUrls]);

  // Older-page fetch: 50 at a time before the oldest loaded message,
  // scroll position preserved so the reading spot doesn't jump.
  async function loadOlder() {
    const oldest = messages[0];
    if (!oldest || loadingOlder) return;
    setLoadingOlder(true);
    setError(null);
    // Anchor: the oldest loaded message's viewport offset. Restoring
    // by element (not page-height delta) stays correct even if the
    // prepended page contains images that shift layout.
    const anchorTop =
      document.getElementById(`msg-${oldest.id}`)?.getBoundingClientRect().top ?? null;
    const { data, error: loadError } = await supabase
      .from("messages")
      .select("id, conversation_id, sender_id, body, image_url, reply_to_id, edited_at, created_at, auto_delete_at")
      .eq("conversation_id", conversationId)
      .lt("created_at", oldest.created_at)
      .order("created_at", { ascending: false })
      .limit(50)
      .returns<Message[]>();
    setLoadingOlder(false);
    if (loadError) {
      setError("Couldn't load older messages. Please try again.");
      return;
    }
    const older = [...(data ?? [])].reverse();
    setHasOlder((data ?? []).length >= 50);
    if (older.length > 0) {
      setMessages((prev) => {
        const ids = new Set(prev.map((m) => m.id));
        return [...older.filter((m) => !ids.has(m.id)), ...prev];
      });
      // Reactions on the older page too (best-effort merge).
      const { data: olderReactions } = await supabase
        .from("message_reactions")
        .select("message_id, user_id, emoji")
        .in(
          "message_id",
          older.map((m) => m.id),
        )
        .returns<MessageReaction[]>();
      if (olderReactions && olderReactions.length > 0) {
        setReactions((prev) => {
          const key = (r: MessageReaction) => `${r.message_id}|${r.user_id}|${r.emoji}`;
          const seen = new Set(prev.map(key));
          return [...prev, ...olderReactions.filter((r) => !seen.has(key(r)))];
        });
      }
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          const el = document.getElementById(`msg-${oldest.id}`);
          if (el && anchorTop !== null) {
            const delta = el.getBoundingClientRect().top - anchorTop;
            if (delta !== 0) {
              const scroller = scrollRef.current;
              if (scroller) scroller.scrollTop += delta;
              else window.scrollBy(0, delta);
            }
          }
        });
      });
    }
  }

  // Realtime: new + deleted messages in this conversation (RLS-filtered).
  useEffect(() => {
    const channel = supabase
      .channel(`messages:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const incoming = payload.new as Message;
          // Own-message echo: swap the matching optimistic temp now
          // instead of showing both until the send ack returns.
          if (incoming.sender_id === currentUserId) {
            for (const [tempId, temp] of pendingTempsRef.current) {
              const bodyMatch = (temp.body ?? "") === (incoming.body ?? "");
              const imageMatch =
                Boolean(temp.image_url) === Boolean(incoming.image_url);
              if (bodyMatch && imageMatch) {
                pendingTempsRef.current.delete(tempId);
                if (temp.image_url?.startsWith("blob:")) {
                  URL.revokeObjectURL(temp.image_url);
                }
                setPendingIds((prev) => {
                  const next = new Set(prev);
                  next.delete(tempId);
                  return next;
                });
                setMessages((prev) => {
                  if (prev.some((m) => m.id === incoming.id)) {
                    return prev.filter((m) => m.id !== tempId);
                  }
                  return prev.map((m) => (m.id === tempId ? incoming : m));
                });
                return;
              }
            }
          }
          addMessage(incoming);
        },
      )
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const updated = payload.new as Message | undefined;
          if (!updated?.id) return;
          setMessages((prev) =>
            prev.map((x) => (x.id === updated.id ? { ...x, ...updated } : x)),
          );
        },
      )
      .on(
        "postgres_changes",
        {
          event: "DELETE",
          schema: "public",
          table: "messages",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const old = payload.old as { id?: string };
          if (old?.id) removeMessage(old.id);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, conversationId, addMessage, removeMessage, currentUserId]);

  // Reactions live (0053: one per user per message, so INSERT and
  // emoji-switch UPDATE both merge by replacing that user's row).
  useEffect(() => {
    function applyReaction(row: MessageReaction | undefined) {
      if (!row?.message_id || !row.user_id) return;
      setReactions((prev) => [
        ...prev.filter(
          (r) => !(r.message_id === row.message_id && r.user_id === row.user_id),
        ),
        row,
      ]);
    }
    const channel = supabase
      .channel(`reactions:${conversationId}`)
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "message_reactions" },
        (payload) => applyReaction(payload.new as MessageReaction | undefined),
      )
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "message_reactions" },
        (payload) => applyReaction(payload.new as MessageReaction | undefined),
      )
      .on(
        "postgres_changes",
        { event: "DELETE", schema: "public", table: "message_reactions" },
        (payload) => {
          const old = payload.old as
            | { message_id?: string; user_id?: string }
            | undefined;
          if (!old?.message_id) return;
          setReactions((prev) =>
            prev.filter(
              (r) =>
                !(
                  r.message_id === old.message_id &&
                  r.user_id === old.user_id
                ),
            ),
          );
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, conversationId]);

  // Read receipts: peer opens the thread -> their conversation_reads row
  // upserts -> here (0036 lets participants read each other's mark;
  // postgres_changes is RLS-filtered the same way).
  useEffect(() => {
    const channel = supabase
      .channel(`reads:${conversationId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "conversation_reads",
          filter: `conversation_id=eq.${conversationId}`,
        },
        (payload) => {
          const row = payload.new as { user_id?: string; last_read_at?: string } | undefined;
          const lastReadAt = row?.last_read_at;
          if (row?.user_id === otherUserId && lastReadAt) {
            setPeerReadAt((prev) =>
              !prev || lastReadAt > prev ? lastReadAt : prev,
            );
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, conversationId, otherUserId]);

  // Typing indicator: ephemeral Broadcast on a per-conversation channel.
  // Nothing is stored, nothing is later readable (P-1-safe), and the
  // payload carries no message content — just who + a boolean. The
  // receiver auto-clears after 2.5s so a closed tab can't wedge it on.
  useEffect(() => {
    const channel = supabase
      .channel(`typing:${conversationId}`)
      .on("broadcast", { event: "typing" }, ({ payload }) => {
        const p = payload as { sender_id?: string; typing?: boolean };
        if (p.sender_id !== otherUserId) return;
        setPeerTyping(Boolean(p.typing));
        if (peerTypingTimerRef.current) clearTimeout(peerTypingTimerRef.current);
        if (p.typing) {
          peerTypingTimerRef.current = setTimeout(() => setPeerTyping(false), 2500);
        }
      })
      .subscribe((status) => {
        typingReadyRef.current = status === "SUBSCRIBED";
      });
    typingChannelRef.current = channel;
    return () => {
      typingReadyRef.current = false;
      typingChannelRef.current = null;
      if (peerTypingTimerRef.current) clearTimeout(peerTypingTimerRef.current);
      supabase.removeChannel(channel);
    };
  }, [supabase, conversationId, otherUserId]);

  // Broadcast typing state, throttled to once per 2s. Fire-and-
  // forget — a missed beat just means no indicator until the next keystroke.
  function broadcastTyping(typing: boolean, force = false) {
    if (!typingReadyRef.current || !typingChannelRef.current) return;
    const now = Date.now();
    if (!force && now - lastTypingSentRef.current < 2000) return;
    lastTypingSentRef.current = now;
    void typingChannelRef.current.send({
      type: "broadcast",
      event: "typing",
      payload: { sender_id: currentUserId, typing },
    });
  }

  // Tap anywhere outside the open long-press menu (or Escape) closes it.
  useEffect(() => {
    if (!menuForId) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-message-menu]")) return;
      setMenuForId(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuForId(null);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuForId]);

  // Keep my own read mark current while the thread stays open, so the
  // peer's "Seen" and my dock badge don't go stale between reloads.
  const markedReadRef = useRef<string | null>(null);
  useEffect(() => {
    const lastIncoming = [...messages]
      .reverse()
      .find((m) => m.sender_id !== currentUserId);
    if (!lastIncoming || markedReadRef.current === lastIncoming.id) return;
    markedReadRef.current = lastIncoming.id;
    // Mark with the message's own server timestamp, NOT the phone
    // clock: unread compares DB created_at values, and a lagging
    // device clock would land the mark before the message, leaving
    // the row forever "unread" after a reply.
    void supabase
      .from("conversation_reads")
      .upsert(
        {
          conversation_id: conversationId,
          user_id: currentUserId,
          last_read_at: lastIncoming.created_at,
        },
        { onConflict: "conversation_id,user_id" },
      );
  }, [messages, supabase, conversationId, currentUserId]);

  // Keyboard open/close resizes the visual viewport (and, via
  // interactiveWidget=resizes-content, the dvh layout): while the
  // user is stuck to the bottom, keep the latest message visible
  // above the keyboard instead of leaving it hidden under it.
  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;
    const onResize = () => {
      const el = scrollRef.current;
      if (
        el &&
        (stickRef.current || composerFocusedRef.current) &&
        !userScrolledAwayRef.current &&
        !revealDragRef.current
      ) {
        // overlays-content: the keyboard shrinks the *visual*
        // viewport, not the layout one — stick the content bottom
        // to the visual bottom, not just to max scrollTop.
        const rect = el.getBoundingClientRect();
        const visibleH = Math.max(0, vv.height - rect.top);
        el.scrollTop = Math.max(0, el.scrollHeight - visibleH);
      }
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  // The message list is its own scroller (header/composer pinned).
  // Stick-to-bottom tracks the container, not the window.
  function syncStick(el: HTMLDivElement) {
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
    stickRef.current = nearBottom;
    setScrolledUp(!nearBottom);
    if (nearBottom) setUnreadBelow(0);
  }

  function scrollToBottomSmooth() {
    const el = scrollRef.current;
    if (!el) return;
    const reduced = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    el.scrollTo({
      top: el.scrollHeight,
      behavior: reduced ? "auto" : "smooth",
    });
  }

  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    syncStick(el);
    setMenuForId(null);
  }

  // First paint: land on the latest INSTANTLY (a smooth glide through
  // the whole history reads as a bug). Later arrivals: smooth, and
  // only while sticking to the bottom.
  const mountedRef = useRef(false);
  useEffect(() => {
    if (!stickRef.current) return;
    const firstPaint = !mountedRef.current;
    mountedRef.current = true;
    const scroller = scrollRef.current;
    if (firstPaint && scroller) {
      scroller.scrollTop = scroller.scrollHeight;
      return;
    }
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
    });
  }, [messages.length]);

  // Opening/refreshing ALWAYS lands at the bottom. The first-paint
  // jump above runs once, but late layout keeps moving the goalposts
  // afterward: images loading, the header/composer padding measuring
  // in, and the browser restoring the scroller's old scrollTop on
  // reload. Until the user actually interacts, snap back to the
  // bottom on every content resize (and for a short settle window
  // regardless of stick state, which a restoration jump flips).
  // After that, follow stickRef as usual.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    let interacted = false;
    const settleUntil = performance.now() + 2500;
    const markInteracted = () => {
      interacted = true;
    };
    const snap = () => {
      if (interacted) return;
      if (!stickRef.current && performance.now() > settleUntil) return;
      el.scrollTop = el.scrollHeight;
    };
    el.addEventListener("pointerdown", markInteracted);
    el.addEventListener("wheel", markInteracted, { passive: true });
    const ro = new ResizeObserver(snap);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    // Settle loop: covers transitions (padding animations) that
    // change scrollHeight without a single resize event we can trust.
    let raf = 0;
    const loop = () => {
      snap();
      if (!interacted && performance.now() < settleUntil) {
        raf = requestAnimationFrame(loop);
      }
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      el.removeEventListener("pointerdown", markInteracted);
      el.removeEventListener("wheel", markInteracted);
    };
  }, []);

  // Momentum scrolling for the manual drag scroller: on release the
  // list keeps the finger's velocity, decaying with friction, and
  // rubber-banded overscroll springs back to the edge.
  function cancelScrollAnim() {
    if (scrollAnimRef.current !== null) {
      cancelAnimationFrame(scrollAnimRef.current);
      scrollAnimRef.current = null;
    }
  }
  useEffect(() => () => cancelScrollAnim(), []);

  function springScrollBack(bound?: number) {
    cancelScrollAnim();
    const el0 = scrollRef.current;
    if (!el0) return;
    const max0 = Math.max(0, el0.scrollHeight - el0.clientHeight);
    // Capture the target edge now — never re-derive it per frame.
    const target = bound ?? (el0.scrollTop < 0 ? 0 : max0);
    const reduced =
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduced) {
      el0.scrollTop = target;
      syncStick(el0);
      return;
    }
    const step = () => {
      const el = scrollRef.current;
      if (!el) {
        scrollAnimRef.current = null;
        return;
      }
      const dist = target - el.scrollTop;
      if (Math.abs(dist) <= 0.5) {
        el.scrollTop = target;
        syncStick(el);
        scrollAnimRef.current = null;
        return;
      }
      el.scrollTop += dist * 0.22;
      syncStick(el);
      scrollAnimRef.current = requestAnimationFrame(step);
    };
    scrollAnimRef.current = requestAnimationFrame(step);
  }

  function flingScroll(velocity: number) {
    cancelScrollAnim();
    const el0 = scrollRef.current;
    if (!el0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (Math.abs(velocity) < 0.15) return;
    let v = velocity;
    let lastT = performance.now();
    const step = (t: number) => {
      const el = scrollRef.current;
      if (!el) {
        scrollAnimRef.current = null;
        return;
      }
      const dt = Math.min(50, Math.max(1, t - lastT));
      lastT = t;
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      const next = el.scrollTop + v * dt;
      if (next < 0 || next > max) {
        el.scrollTop = next < 0 ? next * 0.3 : max + (next - max) * 0.3;
        syncStick(el);
        springScrollBack(next < 0 ? 0 : max);
        return;
      }
      el.scrollTop = next;
      syncStick(el);
      v *= Math.pow(0.95, dt / 16.7);
      if (Math.abs(v) > 0.02) {
        scrollAnimRef.current = requestAnimationFrame(step);
      } else {
        scrollAnimRef.current = null;
      }
    };
    scrollAnimRef.current = requestAnimationFrame(step);
  }

  // While dragging, ease scrollTop toward the finger target each
  // frame (frame-rate independent) instead of snapping per pointer
  // event — this is what removes the jitter. ~28ms time constant
  // tracks the finger closely without stepwise jumps.
  function startSmoothScroll() {
    if (scrollAnimRef.current !== null) return;
    let lastT = performance.now();
    const stepFn = (t: number) => {
      const el = scrollRef.current;
      const target = scrollTargetRef.current;
      if (!el || target === null) {
        scrollAnimRef.current = null;
        return;
      }
      const dt = Math.min(50, Math.max(1, t - lastT));
      lastT = t;
      const dist = target - el.scrollTop;
      if (Math.abs(dist) <= 0.5) {
        el.scrollTop = target;
        syncStick(el);
        scrollAnimRef.current = null;
        return;
      }
      el.scrollTop += dist * (1 - Math.exp(-dt / 28));
      syncStick(el);
      scrollAnimRef.current = requestAnimationFrame(stepFn);
    };
    scrollAnimRef.current = requestAnimationFrame(stepFn);
  }

  function jumpToLatest() {
    cancelScrollAnim();
    scrollTargetRef.current = null;
    stickRef.current = true;
    setUnreadBelow(0);
    setScrolledUp(false);
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
  }

  function snippetOf(m: Message): string {
    const text = m.body?.trim();
    if (text) return text.replace(/\s+/g, " ").slice(0, 90);
    return m.image_url ? "Image" : "";
  }

  function startReply(m: Message) {
    setReplyTo(m);
    textareaRef.current?.focus({ preventScroll: true });
  }

  async function copyMessage(m: Message) {
    if (!m.body) return;
    let copied = false;
    try {
      await navigator.clipboard.writeText(m.body);
      copied = true;
    } catch {
      // clipboard API needs a secure context (unavailable on plain
      // http dev URLs) — fall back to the legacy execCommand path.
      const ta = document.createElement("textarea");
      ta.value = m.body;
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.appendChild(ta);
      ta.select();
      try {
        copied = document.execCommand("copy");
      } catch {
        copied = false;
      }
      ta.remove();
    }
    if (copied) {
      setCopiedId(m.id);
      setTimeout(() => setCopiedId((prev) => (prev === m.id ? null : prev)), 1500);
    } else {
      setError("Couldn't copy that message.");
    }
  }

  async function toggleReaction(messageId: string, emoji: string) {
    setError(null);
    const mine = reactions.some(
      (r) =>
        r.message_id === messageId && r.user_id === currentUserId && r.emoji === emoji,
    );
    if (mine) {
      const { error: delError } = await supabase
        .from("message_reactions")
        .delete()
        .eq("message_id", messageId)
        .eq("user_id", currentUserId)
        .eq("emoji", emoji);
      if (delError) {
        setError("Couldn't remove that reaction.");
        return;
      }
      setReactions((prev) =>
        prev.filter(
          (r) =>
            !(
              r.message_id === messageId &&
              r.user_id === currentUserId &&
              r.emoji === emoji
            ),
        ),
      );
      return;
    }
    // One reaction per user per message: upsert switches mine if I
    // already reacted with the other emoji.
    const { error: insError } = await supabase
      .from("message_reactions")
      .upsert(
        { message_id: messageId, user_id: currentUserId, emoji },
        { onConflict: "message_id,user_id" },
      );
    if (insError) {
      setError("Couldn't add that reaction.");
      return;
    }
    setReactions((prev) => [
      ...prev.filter(
        (r) => !(r.message_id === messageId && r.user_id === currentUserId),
      ),
      { message_id: messageId, user_id: currentUserId, emoji },
    ]);
  }

  async function handleDelete(id: string) {
    setDeletingId(id);
    const target = messages.find((m) => m.id === id);
    const { error: delError } = await supabase.from("messages").delete().eq("id", id);
    if (delError) {
      setError("Couldn't delete that message. Please try again.");
    } else {
      removeMessage(id);
      // Unsending the reveal prompt also revokes the reveal: route
      // pill + phone line vanish and the composer re-gates.
      if (target?.body === PROMPT_YES || target?.body === PROMPT_OFFER_OWNER) {
        void revokeAutoReveal(conversationId);
      }
    }
    setDeletingId(null);
  }

  const MAX_ATTACHMENTS = 4;

  function onPickFiles(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const picked = Array.from(e.target.files ?? []).slice(0, MAX_ATTACHMENTS);
    for (const f of picked) {
      const err = validateImageFile(f);
      if (err) {
        setError(err);
        e.target.value = "";
        return;
      }
    }
    setFiles(picked);
  }

  function removeFile(index: number) {
    setFiles((prev) => prev.filter((_, i) => i !== index));
    if (files.length <= 1 && fileInputRef.current) fileInputRef.current.value = "";
  }

  async function handleSend(e?: React.FormEvent, bodyOverride?: string) {
    e?.preventDefault();
    setError(null);
    const body = (bodyOverride ?? text).trim();
    if (!body && files.length === 0) return;
    setSending(true);
    stickRef.current = true;
    setUnreadBelow(0);

    // Optimistic temps: bubbles appear instantly, then reconcile
    // with the server rows on ack (rollback + restore on failure).
    const attached = files;
    const replyObj = replyTo;
    const replyId = replyTo?.id ?? null;
    const nowIso = new Date().toISOString();
    const makeTemp = (
      tempBody: string | null,
      imageUrl: string | null,
      tempReplyId: string | null,
    ): Message => ({
      id: `temp-${crypto.randomUUID()}`,
      conversation_id: conversationId,
      sender_id: currentUserId,
      body: tempBody,
      image_url: imageUrl,
      reply_to_id: tempReplyId,
      edited_at: null,
      created_at: nowIso,
      auto_delete_at: nowIso,
    });
    const temps: Message[] =
      attached.length > 0
        ? attached.map((f, i) =>
            makeTemp(i === 0 ? body || null : null, URL.createObjectURL(f), i === 0 ? replyId : null),
          )
        : [makeTemp(body || null, null, replyId)];
    temps.forEach((t) => {
      addMessage(t);
      pendingTempsRef.current.set(t.id, t);
    });
    setPendingIds((prev) => new Set([...prev, ...temps.map((t) => t.id)]));
    setText("");
    setFiles([]);
    setReplyTo(null);
    if (fileInputRef.current) fileInputRef.current.value = "";
    broadcastTyping(false, true);

    const settleTemp = (tempId: string, real?: Message) => {
      pendingTempsRef.current.delete(tempId);
      setMessages((prev) => {
        if (real) {
          if (prev.some((m) => m.id === real.id)) {
            return prev.filter((m) => m.id !== tempId);
          }
          return prev.map((m) => (m.id === tempId ? real : m));
        }
        return prev.filter((m) => m.id !== tempId);
      });
      setPendingIds((prev) => {
        const next = new Set(prev);
        next.delete(tempId);
        return next;
      });
      const temp = temps.find((t) => t.id === tempId);
      if (temp?.image_url?.startsWith("blob:")) {
        URL.revokeObjectURL(temp.image_url);
      }
    };
    const rollback = (fromIndex: number) => {
      temps.slice(fromIndex).forEach((t) => settleTemp(t.id));
      setText(body);
      setFiles(attached);
      if (replyObj) setReplyTo(replyObj);
    };

    const uploadedPaths: string[] = [];

    try {
      // Upload every attachment first (Storage enforces type/size
      // server-side too), then send: body rides the first image, the
      // rest go image-only — one message row per image.
      for (const f of attached) {
        const ext = extForMime(f.type);
        const path = `${conversationId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from(CHAT_BUCKET)
          .upload(path, f, { contentType: f.type, upsert: false });
        if (upErr) {
          setError("Image upload failed. Please try again.");
          // Best-effort: don't leave the already-uploaded strays behind.
          if (uploadedPaths.length > 0) {
            void supabase.storage.from(CHAT_BUCKET).remove(uploadedPaths);
          }
          rollback(0);
          return;
        }
        uploadedPaths.push(path);
      }

      const sends: Array<{
        body: string;
        imagePath: string | null;
        replyToId: string | null;
      }> =
        uploadedPaths.length > 0
          ? uploadedPaths.map((imagePath, i) => ({
              body: i === 0 ? body : "",
              imagePath,
              replyToId: i === 0 ? replyId : null,
            }))
          : [{ body, imagePath: null, replyToId: replyId }];

      for (let i = 0; i < sends.length; i++) {
        const s = sends[i];
        const res = await sendMessage({
          conversationId,
          body: s.body,
          imagePath: s.imagePath,
          replyToId: s.replyToId,
        });
        if (res.error) {
          rollback(i);
          setError(res.error);
          return;
        }
        settleTemp(temps[i].id, res.message);
        // Sending implies I've seen everything before it: advance my
        // read mark past all incoming (server timestamp of my own
        // message) so the dock badge/RPC can't linger after a reply —
        // e.g. a prompt-panel answer sent in a thread that was already
        // open when the starter's message arrived live.
        if (res.message) {
          void supabase
            .from("conversation_reads")
            .upsert(
              {
                conversation_id: conversationId,
                user_id: currentUserId,
                last_read_at: res.message.created_at,
              },
              { onConflict: "conversation_id,user_id" },
            );
        }
      }
    } finally {
      setSending(false);
    }
  }

  let lastDay = "";
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const lastMineId = [...messages].reverse().find((m) => m.sender_id === currentUserId)?.id;
  const lastMessageId = messages[messages.length - 1]?.id;
  // First incoming message past my pre-visit read mark (null = none read
  // yet, so the divider sits before the first incoming message). Once
  // I've replied after it, the caught-up boundary no longer applies —
  // hide the divider instead of leaving it up for the whole visit with
  // my own reply sitting below it.
  const firstUnreadIdx = messages.findIndex(
    (m) =>
      m.sender_id !== currentUserId &&
      (!initialSelfReadAt || m.created_at > initialSelfReadAt),
  );
  const firstUnreadId =
    firstUnreadIdx >= 0 &&
    !messages
      .slice(firstUnreadIdx + 1)
      .some((m) => m.sender_id === currentUserId)
      ? messages[firstUnreadIdx].id
      : undefined;
  const visibleMessages = messages;
  const effectiveReveal = revealAll;

  // Prompt gate ('get' rides): the starter messages first; until the
  // owner answers with a Yes/No prompt both composers are greyed out.
  // "Yes" unlocks + auto-reveals (server-side in sendMessage); "No"
  // locks the conversation permanently. Derived live from messages.
  const gateOwnerId = viewerIsOwner ? currentUserId : otherUserId;
  const gateStarterId = viewerIsOwner ? otherUserId : currentUserId;
  const gateOwnerMsgs =
    rideType === "get"
      ? messages.filter((m) => m.sender_id === gateOwnerId)
      : [];
  const lastOwnerPrompt =
    rideType === "get"
      ? [...gateOwnerMsgs]
          .reverse()
          .find((m) => m.body === PROMPT_NO || m.body === PROMPT_OFFER_OWNER)
      : undefined;
  const gateLocked = rideType === "get" && lastOwnerPrompt?.body === PROMPT_NO;
  const gatePending =
    rideType === "get" &&
    !gateLocked &&
    gateOwnerMsgs.length === 0 &&
    messages.some((m) => m.sender_id === gateStarterId);
  // Offer prompt gate: pending until the owner sends their prompt.
  // The starter's canned prompt can be sent while pending; the
  // owner's prompt (once the starter has messaged) auto-reveals.
  const offerOwnerMsgs =
    rideType === "offer"
      ? messages.filter((m) => m.sender_id === gateOwnerId)
      : [];
  const offerPending = rideType === "offer" && offerOwnerMsgs.length === 0;
  const starterSentAny = messages.some(
    (m) => m.sender_id === gateStarterId,
  );
  const composerDisabled = gatePending || gateLocked || offerPending;
  const starterSentClosing = messages.some(
    (m) => m.sender_id === gateStarterId && m.body === PROMPT_CLOSING,
  );
  // While gated, the greyed composer is replaced by a liquid-glass
  // prompt panel (below); it renders only when it has content.
  const showPromptPanel =
    (gatePending && viewerIsOwner) ||
    (offerPending && viewerIsOwner && starterSentAny) ||
    (gateLocked && !viewerIsOwner && !starterSentClosing) ||
    (gateLocked && viewerIsOwner && starterSentClosing);

  return (
    <div className="reveal flex min-h-0 flex-1 flex-col">
      {/* Scroll area: safety/reveal panels ride at the top of it;
          only this region scrolls — header, toolbar and composer
          stay pinned. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          onWheel={(e) => {
            if (e.deltaY < 0) userScrolledAwayRef.current = true;
            else if (e.deltaY > 0) userScrolledAwayRef.current = false;
          }}
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button, a, textarea, input")) return;
            cancelScrollAnim();
            scrollReducedRef.current = window.matchMedia(
              "(prefers-reduced-motion: reduce)",
            ).matches;
            scrollTargetRef.current = scrollRef.current?.scrollTop ?? null;
            revealDragRef.current = {
              x: e.clientX,
              y: e.clientY,
              dx: 0,
              lastY: e.clientY,
              vel: 0,
              lastT: performance.now(),
              scrolled: false,
            };
          }}
          onPointerMove={(e) => {
            const s = revealDragRef.current;
            if (!s) return;
            const dx = e.clientX - s.x;
            const dy = e.clientY - s.y;
            s.dx = dx;
            // Instagram-style: dragging the list left slides every
            // bubble and fades in all timestamps together. Loose
            // direction lock (leftward beyond half the vertical
            // drift counts) so natural diagonal drags still reveal.
            // Mostly-vertical drags scroll the list MANUALLY: with
            // touch-action none the browser never claims the gesture
            // (which used to cancel it via pointercancel mid-reveal).
            if (dx < 0 && -dx > Math.abs(dy) * 0.5) {
              setRevealAll(Math.min(1, -dx / 64));
            } else if (Math.abs(dy) >= Math.abs(dx)) {
              const el = scrollRef.current;
              if (el) {
                const now = performance.now();
                const dtMs = Math.max(1, now - s.lastT);
                // 1.5× finger travel: the list moves half again as far.
                const step = -(e.clientY - s.lastY) * 1.5;
                const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
                const pos = scrollTargetRef.current ?? el.scrollTop;
                let next = pos + step;
                // Rubber-band past either edge: resist outward travel,
                // full speed coming back inside.
                if (pos < 0) {
                  next = step < 0 ? pos + step * 0.35 : pos + step;
                } else if (pos > maxTop) {
                  next = step > 0 ? pos + step * 0.35 : pos + step;
                } else if (next < 0) {
                  next *= 0.35;
                } else if (next > maxTop) {
                  next = maxTop + (next - maxTop) * 0.35;
                }
                const applied = next - pos;
                s.vel = s.vel * 0.7 + (applied / dtMs) * 0.3;
                s.scrolled = true;
                // Deliberate drag away from the end while focused:
                // remember it so keyboard resizes don't yank back.
                if (composerFocusedRef.current) {
                  const nearB =
                    el.scrollHeight - next - el.clientHeight < 24;
                  userScrolledAwayRef.current = !nearB;
                }
                scrollTargetRef.current = next;
                if (scrollReducedRef.current) {
                  el.scrollTop = next;
                  syncStick(el);
                } else {
                  startSmoothScroll();
                }
              }
              setRevealAll(0);
            } else if (dx >= 0) {
              setRevealAll(0);
            }
            s.lastY = e.clientY;
            s.lastT = performance.now();
          }}
          onPointerUp={() => {
            const s = revealDragRef.current;
            revealDragRef.current = null;
            cancelScrollAnim();
            scrollTargetRef.current = null;
            setRevealAll(0);
            const el = scrollRef.current;
            if (el && s?.scrolled) {
              const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
              if (el.scrollTop < 0 || el.scrollTop > maxTop) {
                springScrollBack(el.scrollTop < 0 ? 0 : maxTop);
              } else {
                // A finger that paused before lifting isn't flinging.
                const stale = performance.now() - s.lastT > 90;
                flingScroll(stale ? 0 : s.vel);
              }
            }
          }}
          onPointerCancel={() => {
            revealDragRef.current = null;
            cancelScrollAnim();
            scrollTargetRef.current = null;
            setRevealAll(0);
            const el = scrollRef.current;
            if (el) {
              const maxTop = Math.max(0, el.scrollHeight - el.clientHeight);
              if (el.scrollTop < 0 || el.scrollTop > maxTop) {
                springScrollBack(el.scrollTop < 0 ? 0 : maxTop);
              }
            }
          }}
          style={{
            touchAction: "none",
            // Pad-top animates so the route pill's silent appearance
            // glides the list down instead of jumping it.
            transition: "padding-top 0.35s ease",
            paddingTop: pinnedPad || undefined,
            scrollPaddingTop: pinnedPad || undefined,
            paddingBottom: composerPad || undefined,
            scrollPaddingBottom: composerPad || undefined,
            // Scroll-edge fade: messages dissolve as they pass under
            // the pinned header/composer instead of slicing through
            // the glass. Fade completes exactly at each measured pad.
            maskImage: `linear-gradient(to bottom, transparent 0px, black ${pinnedPad}px, black calc(100% - ${composerPad}px), transparent 100%)`,
            WebkitMaskImage: `linear-gradient(to bottom, transparent 0px, black ${pinnedPad}px, black calc(100% - ${composerPad}px), transparent 100%)`,
          }}
          className="no-scrollbar min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain bg-app"
        >
          <div className="px-5">{topContent}</div>
          <div className="px-[4px] py-4" aria-live="polite">
        {hasOlder && messages.length > 0 ? (
          <div className="flex justify-center">
            <button
              type="button"
              onClick={loadOlder}
              disabled={loadingOlder}
              className="btn btn-ghost min-h-11 px-4 text-primary disabled:opacity-50"
            >
              {loadingOlder ? "Loading…" : "Load older messages"}
            </button>
          </div>
        ) : null}
        {visibleMessages.length === 0 ? (
          <p className="py-8 text-center text-sm text-faint">
            No messages yet. Say hello.
          </p>
        ) : (
          visibleMessages.map((m, idx) => {
            const mine = m.sender_id === currentUserId;
            // 4px between consecutive bubbles from the same sender,
            // 16px where the sender changes.
            const gapBefore =
              idx === 0
                ? undefined
                : visibleMessages[idx - 1].sender_id !== m.sender_id
                  ? 16
                  : 4;
            const quoted = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;
            const thumbsUp = reactions.filter(
              (r) => r.message_id === m.id && r.emoji === "👍",
            );
            const myThumbsUp = thumbsUp.some((r) => r.user_id === currentUserId);
            const timeGroup = (
              <span className="flex items-center gap-1.5">
                <span>{timeLabel(m.created_at)}</span>
                {m.edited_at ? <span>· edited</span> : null}
              </span>
            );
            const day = dayKey(m.created_at);
            const showDay = day !== lastDay;
            lastDay = day;
            return (
              <div
                key={m.id}
                id={`msg-${m.id}`}
                style={{ containerType: "inline-size", marginTop: gapBefore }}
                className={`relative scroll-mt-24 rounded-2xl ${
                  menuForId === m.id ? "z-30" : "z-0"
                }`}
              >
                {showDay ? (
                  <p className="mb-8 pb-1 pt-2 text-center text-[11px] font-medium text-faint">
                    {dayLabel(m.created_at)}
                  </p>
                ) : null}
                {m.id === firstUnreadId ? (
                  <div className="flex items-center gap-3 pb-1 pt-2" aria-label="New messages">
                    <span aria-hidden="true" className="flex-1" />
                    <span className="text-[11px] font-semibold text-faint">New messages</span>
                    <span aria-hidden="true" className="flex-1" />
                  </div>
                ) : null}
                <div className={`relative flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  <div
                    data-bubble-wrap=""
                    className={`relative flex w-fit max-w-[80%] flex-col items-end ${
                      revealAll === 0 && swipe?.id !== m.id
                        ? "transition-transform duration-200"
                        : ""
                    }`}
                    style={{
                      transform: `translateX(${
                        (swipe?.id === m.id && swipe.dx > 0 ? swipe.dx : 0) -
                        (mine ? 60 * effectiveReveal : 0)
                      }px)`,
                    }}
                  >
                  <div
                    tabIndex={0}
                    onKeyDown={(e) => {
                      // Keyboard parity for long-press: Enter on the
                      // focused bubble opens its options menu.
                      if (e.target !== e.currentTarget) return;
                      if (e.key === "Enter") {
                        e.preventDefault();
                        setMenuForId(m.id);
                      }
                    }}
                    onPointerDown={(e) => {
                      if ((e.target as HTMLElement).closest("button, a, textarea, input")) return;
                      if (pendingIds.has(m.id)) return;
                      if (menuForId && menuForId !== m.id) setMenuForId(null);
                      swipeStartRef.current = { id: m.id, x: e.clientX, y: e.clientY };
                      // Long-press (~450ms still) opens the options menu.
                      // Rects are captured NOW: e.currentTarget is
                      // released once the handler returns, so reading
                      // it inside the timer would dereference null.
                      const bubbleRect = e.currentTarget.getBoundingClientRect();
                      const scrollerRect = scrollRef.current?.getBoundingClientRect();
                      // The scroller runs *behind* the floating
                      // composer, so flip against the composer's top
                      // edge instead of the scroller's bottom.
                      const flipsUp =
                        bubbleRect.bottom + 170 >
                        (scrollerRect?.bottom ?? window.innerHeight) -
                          composerPad;
                      if (longPressTimerRef.current) clearTimeout(longPressTimerRef.current);
                      longPressTimerRef.current = setTimeout(() => {
                        longPressTimerRef.current = null;
                        swipeStartRef.current = null;
                        setSwipe(null);
                        setMenuFlipped(flipsUp);
                        setMenuForId((prev) => (prev === m.id ? null : m.id));
                        navigator.vibrate?.(10);
                      }, 450);
                      // Capture so move/up keep coming to this bubble
                      // even when the finger leaves its bounds (mouse).
                      try {
                        e.currentTarget.setPointerCapture(e.pointerId);
                      } catch {
                        // Touch uses implicit capture; failure is fine.
                      }
                    }}
                    onPointerMove={(e) => {
                      const s = swipeStartRef.current;
                      if (!s || s.id !== m.id) return;
                      const dx = e.clientX - s.x;
                      const dy = e.clientY - s.y;
                      // Moved enough to be a scroll/swipe: cancel long-press.
                      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                        if (longPressTimerRef.current) {
                          clearTimeout(longPressTimerRef.current);
                          longPressTimerRef.current = null;
                        }
                      }
                      // Direction lock: a mostly-vertical drag is a
                      // scroll — don't fight it or move the bubble.
                      // Horizontal either way moves the bubble: right
                      // swipes toward reply, left slides reveal the
                      // timestamp (Instagram-style).
                      if (Math.abs(dy) >= Math.abs(dx)) {
                        setSwipe(null);
                        return;
                      }
                      if (dx > 0) setSwipe({ id: m.id, dx: Math.min(dx, 72) });
                      // Leftward drags are handled at the scroller
                      // level (reveal-all timestamps), not per-bubble.
                      // Commit as soon as the swipe is unmistakably a
                      // reply: waiting for pointerup loses to the
                      // browser claiming the gesture for scrolling
                      // (pointercancel) on fast/diagonal swipes.
                      if (dx > 64) {
                        swipeStartRef.current = null;
                        setSwipe(null);
                        startReply(m);
                      }
                    }}
                    onPointerUp={(e) => {
                      if (longPressTimerRef.current) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                      const s = swipeStartRef.current;
                      swipeStartRef.current = null;
                      const dx = s ? e.clientX - s.x : 0;
                      const dy = s ? e.clientY - s.y : 0;
                      setSwipe(null);
                      if (s && s.id === m.id && dx > 56 && dx > Math.abs(dy)) {
                        startReply(m);
                        return;
                      }
                      // Double-tap toggles a silent 👍 (no emoji UI,
                      // beyond the small pill it lights up below).
                      if (s && s.id === m.id && Math.abs(dx) < 10 && Math.abs(dy) < 10) {
                        const now = Date.now();
                        const last = lastTapRef.current;
                        if (last && last.id === m.id && now - last.time < 500) {
                          lastTapRef.current = null;
                          navigator.vibrate?.(10);
                          void toggleReaction(m.id, "👍");
                        } else {
                          lastTapRef.current = { id: m.id, time: now };
                        }
                      }
                    }}
                    onPointerCancel={() => {
                      if (longPressTimerRef.current) {
                        clearTimeout(longPressTimerRef.current);
                        longPressTimerRef.current = null;
                      }
                      swipeStartRef.current = null;
                      setSwipe(null);
                    }}
                    onContextMenu={(e) => e.preventDefault()}
                    style={{
                      touchAction: "pan-y",
                    }}
                    className={`relative w-full select-none rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content focus-visible:ring-2 focus-visible:ring-primary ${
                      pendingIds.has(m.id) ? "opacity-60" : ""
                    }`}
                  >
                    {menuForId === m.id ? (
                          <div
                            data-message-menu
                            className={`liquid-glass absolute right-1 z-30 flex w-44 flex-col rounded-[20px] p-1.5 ${
                              menuFlipped ? "bottom-full mb-1" : "top-9"
                            }`}
                            role="menu"
                            aria-label="Message options"
                          >
                            {m.body ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuForId(null);
                                  void copyMessage(m);
                                }}
                                className="flex min-h-11 items-center rounded-lg px-3 text-left text-sm text-content hover:bg-white/10"
                              >
                                {copiedId === m.id ? "Copied" : "Copy"}
                              </button>
                            ) : null}
                            {mine ? (
                              <button
                                type="button"
                                role="menuitem"
                                disabled={deletingId === m.id}
                                onClick={() => {
                                  setMenuForId(null);
                                  void handleDelete(m.id);
                                }}
                                className="flex min-h-11 items-center rounded-lg px-3 text-left text-sm font-medium text-danger hover:bg-white/10 disabled:opacity-50"
                              >
                                {deletingId === m.id ? "Unsending…" : "Unsend"}
                              </button>
                            ) : null}
                          </div>
                    ) : null}
                    {/* Timestamp: anchored to the bubble content only
                        (above the reaction pill, outside Seen), so its
                        vertical center is the bubble's center regardless
                        of Seen/reaction. Horizontally its right edge
                        aligns to the row's right edge (one column for
                        both sides): sent bubbles are right-aligned, so
                        compensating their -60px slide lands the right
                        edge on the row edge; incoming bubbles are
                        left-aligned, so 100cqw (row width) does it. */}
                    <div
                      className="relative"
                      data-bubble-content={
                        m.body && !m.image_url ? "" : undefined
                      }
                    >
                    {mine ? (
                      <span
                        aria-hidden="true"
                        data-bubble-timestamp=""
                        className="pointer-events-none absolute left-full top-1/2 flex whitespace-nowrap text-[11px] text-muted"
                        style={{
                          opacity: Math.max(
                            0,
                            Math.min(1, (effectiveReveal - 0.15) / 0.85),
                          ),
                          transform: `translate(calc(${(1 - effectiveReveal) * 120 + 60 * effectiveReveal + 12}px - 100%), -50%)`,
                        }}
                      >
                        {timeGroup}
                      </span>
                    ) : (
                      <span
                        aria-hidden="true"
                        data-bubble-timestamp=""
                        className="pointer-events-none absolute left-0 top-1/2 flex whitespace-nowrap text-[11px] text-muted"
                        style={{
                          opacity: Math.max(
                            0,
                            Math.min(1, (effectiveReveal - 0.15) / 0.85),
                          ),
                          transform: `translate(calc(${(1 - effectiveReveal) * 120}px + 100cqw - 100% - 12px), -50%)`,
                        }}
                      >
                        {timeGroup}
                      </span>
                    )}
                    {m.reply_to_id ? (
                      <div
                        className="mb-2 line-clamp-3 rounded-lg border-l-2 border-hairline bg-white/5 px-2 py-1 text-xs text-muted"
                      >
                        {quoted ? (
                          <>
                            <span className="block font-semibold">
                              {quoted.sender_id === currentUserId ? "You" : otherName}
                            </span>
                            <span>{snippetOf(quoted)}</span>
                          </>
                        ) : (
                          "Original message unavailable"
                        )}
                      </div>
                    ) : null}
                    {m.image_url ? (
                      <div className={m.body ? "mb-2" : ""}>
                        {pendingIds.has(m.id) && m.image_url.startsWith("blob:") ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={m.image_url}
                            alt="Shared image"
                            className="h-auto w-full max-w-[240px] rounded-xl"
                          />
                        ) : (
                          <ChatImage path={m.image_url} />
                        )}
                      </div>
                    ) : null}
                    {m.body ? (
                      <p className="wrap-anywhere whitespace-pre-wrap">
                        {renderBody(m.body, mine)}
                      </p>
                    ) : null}
                    </div>
                    {thumbsUp.length > 0 ? (
                      <div
                        className={`absolute top-1/2 z-10 flex -translate-y-1/2 flex-wrap gap-1 ${
                          mine ? "right-full mr-[2px]" : "left-full ml-[2px]"
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleReaction(m.id, "👍")}
                          aria-pressed={myThumbsUp}
                          aria-label={
                            myThumbsUp ? "Remove your thumbs up" : "React with thumbs up"
                          }
                          className="inline-flex min-h-7 items-center justify-center px-1 text-sm leading-none"
                        >
                          <span aria-hidden="true">👍</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                  {mine &&
                  m.id === lastMineId &&
                  m.id === lastMessageId &&
                  peerReadAt &&
                  peerReadAt >= m.created_at ? (
                    <div className="mt-0.5 self-end pr-3 text-[11px] font-medium text-faint">
                      Seen
                    </div>
                  ) : null}
                  </div>
                </div>
              </div>
            );
          })
        )}
        {gatePending && !viewerIsOwner ? (
          <p className="mt-6 text-center text-sm text-faint">
            Waiting for response…
          </p>
        ) : null}
        {showPromptPanel ? (
        <div className="liquid-glass ml-auto mt-4 flex w-fit max-w-full flex-col gap-1 rounded-[16px] p-2">
        {gatePending && viewerIsOwner ? (
          <div className="flex flex-col gap-2">
            <p className="text-center text-sm font-medium text-muted">
              Select your response
            </p>
            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSend(undefined, PROMPT_YES)}
                className="flex w-fit max-w-full self-end items-center justify-center rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                {PROMPT_YES}
              </button>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSend(undefined, PROMPT_NO)}
                className="flex w-fit max-w-full self-end items-center justify-center rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                {PROMPT_NO}
              </button>
              <button
                type="button"
                onClick={() => router.push("/chat")}
                className="flex min-h-11 w-full items-center justify-center rounded-2xl px-3 text-sm font-medium text-danger transition-colors hover:bg-white/10"
              >
                Ignore and leave chat
              </button>
            </div>
          </div>
        ) : null}
        {offerPending && viewerIsOwner ? (
          starterSentAny ? (
            <div className="flex flex-col gap-1">
              <p className="text-center text-sm font-medium text-muted">
                Select a response:
              </p>
              <button
                type="button"
                disabled={sending}
                onClick={() => void handleSend(undefined, PROMPT_OFFER_OWNER)}
                className="mt-3 flex w-fit max-w-full self-end items-center justify-center rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content transition-colors hover:bg-white/20 disabled:opacity-50"
              >
                {PROMPT_OFFER_OWNER}
              </button>
              <button
                type="button"
                onClick={() => router.push("/chat")}
                className="flex min-h-11 w-full items-center justify-center rounded-2xl px-3 text-sm font-medium text-danger transition-colors hover:bg-white/10"
              >
                Ignore and leave chat
              </button>
            </div>
          ) : null
        ) : null}
        {gateLocked && viewerIsOwner && starterSentClosing ? (
          <div className="flex flex-col gap-1">
            <p className="text-center text-sm font-medium text-muted">
              Select a response:
            </p>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend(undefined, PROMPT_OFFER_OWNER)}
              className="mt-3 flex w-fit max-w-full self-end items-center justify-center rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content transition-colors hover:bg-white/20 disabled:opacity-50"
            >
              {PROMPT_OFFER_OWNER}
            </button>
            <button
              type="button"
              onClick={() => router.push("/chat")}
              className="flex min-h-11 w-full items-center justify-center rounded-2xl px-3 text-sm font-medium text-danger transition-colors hover:bg-white/10"
            >
              Ignore and leave chat
            </button>
          </div>
        ) : null}
        {gateLocked && !viewerIsOwner && !starterSentClosing ? (
          <div className="flex flex-col gap-1">
            <p className="text-center text-sm font-medium text-muted">
              Select a response:
            </p>
            <button
              type="button"
              disabled={sending}
              onClick={() => void handleSend(undefined, PROMPT_CLOSING)}
              className="mt-3 flex w-fit max-w-full self-end items-center justify-center rounded-2xl border border-hairline bg-white/10 px-3 py-2 text-sm text-content transition-colors hover:bg-white/20 disabled:opacity-50"
            >
              {PROMPT_CLOSING}
            </button>
            <button
              type="button"
              onClick={() => router.push("/chat")}
              className="flex min-h-11 w-full items-center justify-center rounded-2xl px-3 text-sm font-medium text-danger transition-colors hover:bg-white/10"
            >
              Ignore and leave chat
            </button>
          </div>
        ) : null}
        </div>
        ) : null}
        <div ref={bottomRef} />
          </div>
        </div>

        {scrolledUp && messages.length > 0 ? (
          <div
            className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center"
            style={{ bottom: composerPad + 12 }}
          >
            <button
              type="button"
              onClick={jumpToLatest}
              aria-label={
                unreadBelow > 0
                  ? `Jump to latest messages (${unreadBelow} new)`
                  : "Jump to latest messages"
              }
              onPointerMove={liquidPressMove}
              className="liquid-glass pointer-events-auto relative flex h-11 w-11 items-center justify-center rounded-full text-content"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 4v16M6 14l6 6 6-6" />
              </svg>
              {unreadBelow > 0 ? (
                <span
                  aria-hidden="true"
                  className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold leading-none text-white tabular-nums"
                >
                  {unreadBelow > 99 ? "99+" : unreadBelow}
                </span>
              ) : null}
            </button>
          </div>
        ) : null}

      {/* Composer + typing float over the scroller's bottom (the
          space behind the composer is scrollable area too). The
          wrapper is pointer-transparent except on the form itself,
          so scroll gestures over the gaps still reach the list. */}
      <div
        ref={composerRef}
        className="pointer-events-none absolute inset-x-0 bottom-0 z-20"
      >
      {peerTyping ? (
        <p className="px-5 pb-1 text-xs text-faint" aria-live="polite">
          Typing…
        </p>
      ) : null}

      {/* Composer — replaced entirely when blocked: RLS would reject
          every send, so offering the box only produced a generic error. */}
      {blocked ? (
        <p
          className="safe-bottom px-5 py-4 text-center text-sm text-muted"
          role="status"
        >
          You blocked this person. Unblock to message again.
        </p>
      ) : (
      <form
        onSubmit={handleSend}
        className="pointer-events-auto safe-bottom px-[4px] pt-3"
      >
        {replyTo && !composerDisabled ? (
          <div className="liquid-glass mb-2 flex items-center gap-3 rounded-[20px] px-4 py-[3px] text-base text-muted">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold text-content">
                Reply to:
              </span>{" "}
              {snippetOf(replyTo)}
            </span>
            <button
              type="button"
              aria-label="Cancel reply"
              onClick={() => setReplyTo(null)}
              className="flex h-11 w-11 shrink-0 items-center justify-center text-danger"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                aria-hidden="true"
              >
                <path d="M6 6l12 12M18 6L6 18" />
              </svg>
            </button>
          </div>
        ) : null}
        {files.length > 0 ? (
          <div className="mb-2 flex flex-col gap-1">
            {files.map((f, i) => (
              <div
                key={`${f.name}-${i}`}
                className="flex min-w-0 items-center gap-2 text-xs text-muted"
              >
                {previewUrls[i] ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={previewUrls[i]}
                    alt="Selected attachment preview"
                    className="h-10 w-10 shrink-0 rounded-lg border border-hairline object-cover"
                  />
                ) : null}
                <span className="wrap-anywhere min-w-0 flex-1 truncate">{f.name}</span>
                <button
                  type="button"
                  onClick={() => removeFile(i)}
                  className="shrink-0 font-medium text-danger"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {error ? (
          <p className="mb-2 text-xs text-danger" role="alert">
            {error}
          </p>
        ) : null}

        {!composerDisabled ? (
        <div className="liquid-glass mb-2 flex items-center gap-1 rounded-[20px] p-1.5">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={onPickFiles}
            className="hidden"
            id="chat-image-input"
          />
          <button
            type="button"
            aria-label="Attach images"
            title="Attach images"
            disabled={composerDisabled}
            onClick={() => fileInputRef.current?.click()}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-content transition-all hover:bg-white/10 active:scale-95 disabled:opacity-40"
          >
            <svg
              width="26"
              height="26"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M12 4v16M4 12h16" />
            </svg>
          </button>
          <textarea
            ref={textareaRef}
            value={text}
            onPointerDown={() => {
              // Tapping back into the composer re-sticks to the end.
              composerFocusedRef.current = true;
              if (userScrolledAwayRef.current) {
                userScrolledAwayRef.current = false;
                stickRef.current = true;
                scrollToBottomSmooth();
              }
            }}
            onFocus={() => {
              // Composer in use: default to the end (latest message
              // above the keyboard), smoothly. Scrolling away by
              // drag/wheel is still allowed (userScrolledAwayRef).
              composerFocusedRef.current = true;
              userScrolledAwayRef.current = false;
              cancelScrollAnim();
              stickRef.current = true;
              setUnreadBelow(0);
              setScrolledUp(false);
              requestAnimationFrame(() => scrollToBottomSmooth());
            }}
            onBlur={() => {
              composerFocusedRef.current = false;
            }}
            onChange={(e) => {
              setText(e.target.value);
              broadcastTyping(e.target.value.trim().length > 0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSend(e as unknown as React.FormEvent);
              }
            }}
            rows={1}
            maxLength={MAX_MESSAGE_LENGTH}
            disabled={composerDisabled}
            placeholder="Message"
            enterKeyHint="send"
            autoCapitalize="sentences"
            autoCorrect="on"
            className="max-h-32 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-base text-content outline-none placeholder:text-faint"
          />
          <button
            type="submit"
            disabled={
              sending || composerDisabled || (!text.trim() && files.length === 0)
            }
            aria-label={sending ? "Sending…" : "Send message"}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-black transition-all hover:opacity-90 active:scale-95 disabled:bg-white/40 disabled:text-black"
          >
            {sending ? (
              <span aria-hidden="true" className="text-sm font-bold leading-none">
                …
              </span>
            ) : (
              <svg
                width="22"
                height="22"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M12 19V5M5 12l7-7 7 7" />
              </svg>
            )}
          </button>
        </div>
        ) : null}
      </form>
      )}
      </div>
      </div>
    </div>
  );
}
