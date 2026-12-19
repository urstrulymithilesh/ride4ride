"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

/**
 * Set/clear my private nickname for the other participant in this
 * chat (0049). Shown in place of their display name in my inbox and
 * thread header only — they never see it.
 */
export function NicknameForm({
  conversationId,
  userId,
  otherName,
  initialNickname,
}: {
  conversationId: string;
  userId: string;
  otherName: string;
  initialNickname: string | null;
}) {
  const router = useRouter();
  const [value, setValue] = useState(initialNickname ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setSaved(false);
    const nickname = value.trim();
    const supabase = createClient();
    const query = nickname
      ? supabase.from("conversation_nicknames").upsert(
          {
            conversation_id: conversationId,
            user_id: userId,
            nickname: nickname.slice(0, 40),
            updated_at: new Date().toISOString(),
          },
          { onConflict: "conversation_id,user_id" },
        )
      : supabase
          .from("conversation_nicknames")
          .delete()
          .eq("conversation_id", conversationId)
          .eq("user_id", userId);
    const { error: saveError } = await query;
    setBusy(false);
    if (saveError) {
      setError("Couldn't save the nickname.");
      return;
    }
    setSaved(true);
    router.refresh();
  }

  return (
    <form onSubmit={save} className="flex flex-col gap-1">
      <label htmlFor="nickname-input" className="text-xs font-medium text-content">
        Nickname for {otherName} (only you see this)
      </label>
      <div className="flex gap-2">
        <input
          id="nickname-input"
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            setSaved(false);
          }}
          placeholder={otherName}
          maxLength={40}
          className="input min-w-0 flex-1"
        />
        <button
          type="submit"
          disabled={busy}
          className="btn btn-primary shrink-0 px-3 disabled:opacity-50"
        >
          {busy ? "…" : "Save"}
        </button>
      </div>
      {error ? (
        <p className="text-xs text-danger" role="alert">
          {error}
        </p>
      ) : saved ? (
        <p className="text-xs text-muted" role="status">
          Saved.
        </p>
      ) : null}
    </form>
  );
}
