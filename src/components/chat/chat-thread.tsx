"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
import type { Message } from "@/types";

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

export function ChatThread({
  conversationId,
  currentUserId,
  initialMessages,
  initialDraft = "",
}: {
  conversationId: string;
  currentUserId: string;
  initialMessages: Message[];
  /** Prefill from the pin sheet (?draft=) so a typed message survives. */
  initialDraft?: string;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [messages, setMessages] = useState<Message[]>(initialMessages);
  const [text, setText] = useState(initialDraft);
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Append helper that de-dupes by id (own send + realtime echo).
  function addMessage(m: Message) {
    setMessages((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m]));
  }

  function removeMessage(id: string) {
    setMessages((prev) => prev.filter((x) => x.id !== id));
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
  }, [supabase, conversationId]);

  // Track whether the user is near the bottom (window scroll — the page
  // scrolls, not a nested container). New messages only yank down when
  // the user is already reading the latest.
  useEffect(() => {
    const onScroll = () => {
      const nearBottom =
        window.innerHeight + window.scrollY >= document.body.scrollHeight - 240;
      stickRef.current = nearBottom;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  // Initial mount: jump to latest. Later messages: only when sticking.
  useEffect(() => {
    if (!stickRef.current) return;
    const reduced =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    bottomRef.current?.scrollIntoView({
      behavior: reduced ? "auto" : "smooth",
    });
  }, [messages.length]);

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

  function onPickFile(e: React.ChangeEvent<HTMLInputElement>) {
    setError(null);
    const f = e.target.files?.[0] ?? null;
    if (f) {
      const err = validateImageFile(f);
      if (err) {
        setError(err);
        e.target.value = "";
        return;
      }
    }
    setFile(f);
  }

  async function handleSend(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const body = text.trim();
    if (!body && !file) return;
    setSending(true);
    stickRef.current = true;

    try {
      let imagePath: string | null = null;

      if (file) {
        // Client-side type/size already checked; Storage also enforces
        // allowed_mime_types + size server-side.
        const ext = extForMime(file.type);
        const path = `${conversationId}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await supabase.storage
          .from(CHAT_BUCKET)
          .upload(path, file, { contentType: file.type, upsert: false });
        if (upErr) {
          setError("Image upload failed. Please try again.");
          setSending(false);
          return;
        }
        imagePath = path;
      }

      const res = await sendMessage({ conversationId, body, imagePath });
      if (res.error) {
        setError(res.error);
      } else {
        if (res.message) addMessage(res.message);
        setText("");
        setFile(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
      }
    } finally {
      setSending(false);
    }
  }

  let lastDay = "";

  return (
    <div className="reveal flex flex-1 flex-col">
      {/* Messages (oldest -> newest) */}
      <div className="flex-1 space-y-3 py-4" aria-live="polite">
        {messages.length === 0 ? (
          <p className="py-8 text-center text-sm text-faint">No messages yet. Say hello.</p>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === currentUserId;
            const day = dayKey(m.created_at);
            const showDay = day !== lastDay;
            lastDay = day;
            return (
              <div key={m.id}>
                {showDay ? (
                  <p className="pb-1 pt-2 text-center text-[11px] font-medium text-faint">
                    {dayLabel(m.created_at)}
                  </p>
                ) : null}
                <div className={`flex ${mine ? "justify-end" : "justify-start"}`}>
                  <div
                    className={`max-w-[80%] rounded-2xl px-3 py-2 text-sm ${
                      mine
                        ? "bg-primary text-black"
                        : "border border-hairline bg-app text-content"
                    }`}
                  >
                    {m.image_url ? (
                      <div className={m.body ? "mb-2" : ""}>
                        <ChatImage path={m.image_url} />
                      </div>
                    ) : null}
                    {m.body ? (
                      <p className="wrap-anywhere whitespace-pre-wrap">{m.body}</p>
                    ) : null}
                    <div
                      className={`mt-1 flex items-center gap-2 text-[11px] ${
                        mine ? "justify-end text-black/60" : "justify-start text-faint"
                      }`}
                    >
                      <span>{timeLabel(m.created_at)}</span>
                      {mine ? (
                        <button
                          type="button"
                          disabled={deletingId === m.id}
                          onClick={() => handleDelete(m.id)}
                          className="font-medium underline-offset-2 hover:underline disabled:opacity-50"
                          aria-label="Delete message"
                        >
                          {deletingId === m.id ? "Deleting…" : "Delete"}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
        <div ref={bottomRef} />
      </div>

      {/* Composer */}
      <form
        onSubmit={handleSend}
        className="safe-bottom sticky bottom-0 border-t border-hairline bg-app pt-3"
      >
        {file ? (
          <div className="mb-2 flex min-w-0 items-center gap-2 text-xs text-muted">
            <span className="wrap-anywhere min-w-0 flex-1 truncate">{file.name}</span>
            <button
              type="button"
              onClick={() => {
                setFile(null);
                if (fileInputRef.current) fileInputRef.current.value = "";
              }}
              className="shrink-0 font-medium text-danger"
            >
              Remove
            </button>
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
            onChange={onPickFile}
            className="hidden"
            id="chat-image-input"
          />
          <IconButton
            label="Attach image"
            onClick={() => fileInputRef.current?.click()}
          >
            <AttachIcon />
          </IconButton>
          <textarea
            value={text}
            onChange={(e) => setText(e.target.value)}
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
            disabled={sending || (!text.trim() && !file)}
            className="btn btn-primary shrink-0 px-4"
          >
            {sending ? "…" : "Send"}
          </button>
        </div>
      </form>
    </div>
  );
}
