"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createClient } from "@/lib/supabase/client";
import { sendMessage } from "@/app/chat/actions";
import {
  CHAT_BUCKET,
  extForMime,
  validateImageFile,
  MAX_MESSAGE_LENGTH,
} from "@/lib/chat";
import { ChatImage } from "@/components/chat/chat-image";
import { IconButton, AttachIcon } from "@/components/ui/icon-button";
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
}: {
  conversationId: string;
  currentUserId: string;
  otherUserId: string;
  /** Other participant's display name (or my nickname for them). */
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
}) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [text, setText] = useState(initialDraft);
  const [files, setFiles] = useState<File[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [peerReadAt, setPeerReadAt] = useState<string | null>(initialPeerReadAt);
  const [peerTyping, setPeerTyping] = useState(false);
  const [peerOnline, setPeerOnline] = useState(false);
  const [hasOlder, setHasOlder] = useState(initialHasOlder);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [replyTo, setReplyTo] = useState<Message | null>(null);
  const [reactions, setReactions] = useState<MessageReaction[]>(initialReactions);
  const [menuForId, setMenuForId] = useState<string | null>(null);
  const [menuFlipped, setMenuFlipped] = useState(false);
  const [swipe, setSwipe] = useState<{ id: string; dx: number } | null>(null);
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
  const stickRef = useRef(true);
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
        (payload) => addMessage(payload.new as Message),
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
  }, [supabase, conversationId, addMessage, removeMessage]);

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

  // Presence ("Active now"): ephemeral, P-1-safe like typing. Tracks
  // on a per-conversation channel while this thread is open; the sync
  // handler just asks whether the peer's user_id is in the room.
  useEffect(() => {
    const channel = supabase
      .channel(`presence:${conversationId}`)
      .on("presence", { event: "sync" }, () => {
        const state = channel.presenceState() as Record<
          string,
          Array<{ user_id?: string }>
        >;
        const online = Object.values(state)
          .flat()
          .some((meta) => meta.user_id === otherUserId);
        setPeerOnline(online);
      })
      .subscribe(async (status) => {
        if (status === "SUBSCRIBED") {
          await channel.track({ user_id: currentUserId, online_at: new Date().toISOString() });
        }
      });
    return () => {
      setPeerOnline(false);
      void channel.untrack();
      supabase.removeChannel(channel);
    };
  }, [supabase, conversationId, currentUserId, otherUserId]);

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
    void supabase
      .from("conversation_reads")
      .upsert(
        {
          conversation_id: conversationId,
          user_id: currentUserId,
          last_read_at: new Date().toISOString(),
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
      if (el && stickRef.current) el.scrollTop = el.scrollHeight;
    };
    vv.addEventListener("resize", onResize);
    return () => vv.removeEventListener("resize", onResize);
  }, []);

  // The message list is its own scroller (header/composer pinned).
  // Stick-to-bottom tracks the container, not the window.
  function handleScroll() {
    const el = scrollRef.current;
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 240;
    stickRef.current = nearBottom;
    setMenuForId(null);
    setScrolledUp(!nearBottom);
    if (nearBottom) setUnreadBelow(0);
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

  function jumpToLatest() {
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
    try {
      await navigator.clipboard.writeText(m.body);
      setCopiedId(m.id);
      setTimeout(() => setCopiedId((prev) => (prev === m.id ? null : prev)), 1500);
    } catch {
      setError("Couldn't copy that message.");
    }
  }

  function startEdit(m: Message) {
    setEditingId(m.id);
    setEditText(m.body ?? "");
    setError(null);
  }

  async function saveEdit(id: string) {
    const next = editText.trim();
    if (!next) {
      setError("Edited message can't be empty.");
      return;
    }
    if (next.length > MAX_MESSAGE_LENGTH) {
      setError(`Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.`);
      return;
    }
    setSavingEdit(true);
    setError(null);
    const { data, error: editError } = await supabase
      .from("messages")
      .update({ body: next })
      .eq("id", id)
      .select("id, conversation_id, sender_id, body, image_url, reply_to_id, edited_at, created_at, auto_delete_at")
      .single<Message>();
    setSavingEdit(false);
    if (editError || !data) {
      setError("Couldn't save that edit. Please try again.");
      return;
    }
    setMessages((prev) => prev.map((x) => (x.id === data.id ? data : x)));
    setEditingId(null);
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
    const { error: delError } = await supabase.from("messages").delete().eq("id", id);
    if (delError) {
      setError("Couldn't delete that message. Please try again.");
    } else {
      removeMessage(id);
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

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body = text.trim();
    if (!body && files.length === 0) return;
    setSending(true);
    stickRef.current = true;
    setUnreadBelow(0);
    const uploadedPaths: string[] = [];

    try {
      // Upload every attachment first (Storage enforces type/size
      // server-side too), then send: body rides the first image, the
      // rest go image-only — one message row per image.
      for (const f of files) {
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
              replyToId: i === 0 ? (replyTo?.id ?? null) : null,
            }))
          : [{ body, imagePath: null, replyToId: replyTo?.id ?? null }];

      for (const s of sends) {
        const res = await sendMessage({
          conversationId,
          body: s.body,
          imagePath: s.imagePath,
          replyToId: s.replyToId,
        });
        if (res.error) {
          setError(res.error);
          return;
        }
        if (res.message) addMessage(res.message);
      }

      broadcastTyping(false, true);
      setText("");
      setFiles([]);
      setReplyTo(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    } finally {
      setSending(false);
    }
  }

  let lastDay = "";
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  const lastMineId = [...messages].reverse().find((m) => m.sender_id === currentUserId)?.id;
  // First incoming message past my pre-visit read mark (null = none read
  // yet, so the divider sits before the first incoming message).
  const firstUnreadId = messages.find(
    (m) =>
      m.sender_id !== currentUserId &&
      (!initialSelfReadAt || m.created_at > initialSelfReadAt),
  )?.id;
  const visibleMessages = messages;

  return (
    <div className="reveal flex min-h-0 flex-1 flex-col">
      {peerOnline ? (
        <p className="flex items-center gap-1.5 pt-2 text-xs text-muted" role="status">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-success" />
          Active now
        </p>
      ) : null}

      {/* Scroll area: safety/reveal panels ride at the top of it;
          only this region scrolls — header, toolbar and composer
          stay pinned. */}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div
          ref={scrollRef}
          onScroll={handleScroll}
          className="no-scrollbar min-h-0 flex-1 overflow-y-auto overscroll-contain"
        >
          {topContent}
          <div className="space-y-3 py-4" aria-live="polite">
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
          visibleMessages.map((m) => {
            const mine = m.sender_id === currentUserId;
            const quoted = m.reply_to_id ? byId.get(m.reply_to_id) : undefined;
            const thumbsUp = reactions.filter(
              (r) => r.message_id === m.id && r.emoji === "👍",
            );
            const myThumbsUp = thumbsUp.some((r) => r.user_id === currentUserId);
            const timeGroup = (
              <span className="flex items-center gap-1.5">
                <span>{timeLabel(m.created_at)}</span>
                {m.edited_at ? <span>· edited</span> : null}
                {mine && m.id === lastMineId && peerReadAt && peerReadAt >= m.created_at ? (
                  <span className="font-medium text-muted">Seen</span>
                ) : null}
              </span>
            );
            const day = dayKey(m.created_at);
            const showDay = day !== lastDay;
            lastDay = day;
            return (
              <div
                key={m.id}
                id={`msg-${m.id}`}
                className={`relative scroll-mt-24 rounded-2xl ${
                  menuForId === m.id ? "z-30" : "z-0"
                }`}
              >
                {showDay ? (
                  <p className="pb-1 pt-2 text-center text-[11px] font-medium text-faint">
                    {dayLabel(m.created_at)}
                  </p>
                ) : null}
                {m.id === firstUnreadId ? (
                  <div className="flex items-center gap-3 pb-1 pt-2" aria-label="New messages">
                    <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
                    <span className="text-[11px] font-semibold text-faint">New messages</span>
                    <span aria-hidden="true" className="h-px flex-1 bg-hairline" />
                  </div>
                ) : null}
                <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
                  <div
                    className="flex w-fit max-w-[80%] flex-col"
                    style={{
                      transform:
                        swipe?.id === m.id ? `translateX(${swipe.dx}px)` : undefined,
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
                      if (editingId === m.id) return;
                      if (menuForId && menuForId !== m.id) setMenuForId(null);
                      swipeStartRef.current = { id: m.id, x: e.clientX, y: e.clientY };
                      // Long-press (~450ms still) opens the options menu.
                      // Rects are captured NOW: e.currentTarget is
                      // released once the handler returns, so reading
                      // it inside the timer would dereference null.
                      const bubbleRect = e.currentTarget.getBoundingClientRect();
                      const scrollerRect = scrollRef.current?.getBoundingClientRect();
                      const flipsUp =
                        bubbleRect.bottom + 170 >
                        (scrollerRect?.bottom ?? window.innerHeight);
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
                      if (Math.abs(dy) >= dx) {
                        setSwipe(null);
                        return;
                      }
                      if (dx > 0) setSwipe({ id: m.id, dx: Math.min(dx, 72) });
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
                    className={`relative w-full select-none rounded-2xl px-3 py-2 text-sm focus-visible:ring-2 focus-visible:ring-primary ${
                      mine
                        ? "bg-primary text-black"
                        : "border border-hairline bg-app text-content"
                    }`}
                  >
                    {menuForId === m.id ? (
                          <div
                            data-message-menu
                            className={`card absolute right-1 z-30 flex w-44 flex-col !p-1.5 shadow-xl ${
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
                            {mine && m.body ? (
                              <button
                                type="button"
                                role="menuitem"
                                onClick={() => {
                                  setMenuForId(null);
                                  startEdit(m);
                                }}
                                className="flex min-h-11 items-center rounded-lg px-3 text-left text-sm text-content hover:bg-white/10"
                              >
                                Edit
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
                                {deletingId === m.id ? "Deleting…" : "Delete"}
                              </button>
                            ) : null}
                          </div>
                    ) : null}
                    {m.reply_to_id ? (
                      <div
                        className={`mb-2 line-clamp-3 rounded-lg border-l-2 px-2 py-1 text-xs ${
                          mine
                            ? "border-black/40 bg-black/10 text-black/70"
                            : "border-hairline bg-white/5 text-muted"
                        }`}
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
                        <ChatImage path={m.image_url} />
                      </div>
                    ) : null}
                    {editingId === m.id ? (
                      <div className="flex flex-col gap-2">
                        <textarea
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              void saveEdit(m.id);
                            }
                            if (e.key === "Escape") setEditingId(null);
                          }}
                          rows={3}
                          maxLength={MAX_MESSAGE_LENGTH}
                          autoFocus
                          aria-label="Edit message"
                          className="input w-full resize-none py-2"
                        />
                        <div className="flex gap-2">
                          <button
                            type="button"
                            disabled={savingEdit || !editText.trim()}
                            onClick={() => saveEdit(m.id)}
                            className="btn btn-primary min-h-11 px-3 disabled:opacity-50"
                          >
                            {savingEdit ? "Saving…" : "Save"}
                          </button>
                          <button
                            type="button"
                            disabled={savingEdit}
                            onClick={() => setEditingId(null)}
                            className="btn btn-ghost min-h-11 px-3"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : m.body ? (
                      <p className="wrap-anywhere whitespace-pre-wrap">
                        {renderBody(m.body, mine)}
                      </p>
                    ) : null}
                    {thumbsUp.length > 0 ? (
                      <div className="mt-1 flex flex-wrap gap-1">
                        <button
                          type="button"
                          onClick={() => toggleReaction(m.id, "👍")}
                          aria-pressed={myThumbsUp}
                          aria-label={
                            myThumbsUp ? "Remove your thumbs up" : "React with thumbs up"
                          }
                          className={`inline-flex min-h-7 items-center rounded-full border px-2 text-xs leading-none ${
                            myThumbsUp
                              ? "border-primary bg-primary"
                              : "border-hairline bg-transparent"
                          }`}
                        >
                          <span aria-hidden="true">👍</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div
                    className={`mt-1 flex items-center text-[11px] text-faint ${
                      mine ? "justify-end" : "justify-start"
                    }`}
                  >
                    {timeGroup}
                  </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
          </div>
        </div>

        {scrolledUp && messages.length > 0 ? (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center">
            <button
              type="button"
              onClick={jumpToLatest}
              aria-label={
                unreadBelow > 0
                  ? `Jump to latest messages (${unreadBelow} new)`
                  : "Jump to latest messages"
              }
              className="pointer-events-auto relative flex h-11 w-11 items-center justify-center rounded-full bg-primary text-black shadow-lg transition-transform active:scale-95"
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
      </div>

      {peerTyping ? (
        <p className="pb-1 text-xs text-faint" aria-live="polite">
          Typing…
        </p>
      ) : null}

      {/* Composer — replaced entirely when blocked: RLS would reject
          every send, so offering the box only produced a generic error. */}
      {blocked ? (
        <p
          className="safe-bottom border-t border-hairline bg-app px-2 py-4 text-center text-sm text-muted"
          role="status"
        >
          You blocked this person. Unblock to message again.
        </p>
      ) : (
      <form
        onSubmit={handleSend}
        className="safe-bottom border-t border-hairline bg-app pt-3"
      >
        {replyTo ? (
          <div className="mb-2 flex items-center gap-2 rounded-xl border border-hairline bg-app px-3 py-2 text-xs text-muted">
            <span className="min-w-0 flex-1 truncate">
              <span className="font-semibold text-content">
                Replying to {replyTo.sender_id === currentUserId ? "yourself" : "them"}:
              </span>{" "}
              {snippetOf(replyTo)}
            </span>
            <button
              type="button"
              onClick={() => setReplyTo(null)}
              className="shrink-0 font-medium text-danger"
            >
              Cancel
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

        <div className="flex items-end gap-2 pb-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            onChange={onPickFiles}
            className="hidden"
            id="chat-image-input"
          />
          <IconButton
            label="Attach images"
            onClick={() => fileInputRef.current?.click()}
          >
            <AttachIcon />
          </IconButton>
          <textarea
            ref={textareaRef}
            value={text}
            onFocus={() => {
              // Keyboard is coming up: join the bottom (latest message
              // visible above the keyboard) and clear the unread pill.
              stickRef.current = true;
              setUnreadBelow(0);
              setScrolledUp(false);
              requestAnimationFrame(() => {
                const el = scrollRef.current;
                if (el) el.scrollTop = el.scrollHeight;
              });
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
            placeholder="Type a message…"
            enterKeyHint="send"
            autoCapitalize="sentences"
            autoCorrect="on"
            className="input max-h-32 flex-1 resize-none py-2"
          />
          <button
            type="submit"
            disabled={sending || (!text.trim() && files.length === 0)}
            aria-label={sending ? "Sending…" : "Send message"}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-primary bg-primary text-black shadow-md transition-all hover:opacity-90 active:scale-95 disabled:opacity-40 disabled:shadow-none"
          >
            {sending ? (
              <span aria-hidden="true" className="text-sm font-bold leading-none">
                …
              </span>
            ) : (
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
                className="-rotate-90"
              >
                <path d="M4 12h16M14 6l6 6-6 6" />
              </svg>
            )}
          </button>
        </div>
      </form>
      )}
    </div>
  );
}
