import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Caller's unread chat total for the dock badge. Signed-out callers get
 * zero (no badge), never an error.
 *
 * Computed with the exact inbox rules (src/app/chat/page.tsx) instead
 * of the unread_message_count() RPC, so the badge can never disagree
 * with the rows on screen: hidden ("Delete for me") conversations are
 * excluded, and a conversation whose latest message is the caller's
 * own counts zero — replying means everything before it was seen,
 * even if a read mark never advanced (thread already open when the
 * peer's message arrived live). The RPC remains in the DB (0061) but
 * is no longer the badge's source of truth.
 */
export async function GET() {
  const user = await getUser();
  if (!user) return NextResponse.json({ unread: 0 });

  const supabase = await createClient();

  const { data: conversations, error: convosError } = await supabase
    .from("conversations")
    .select("id")
    .returns<Array<{ id: string }>>();
  if (convosError || !conversations || conversations.length === 0) {
    if (convosError) {
      console.error("[chat/unread] conversation list failed:", convosError.message);
    }
    return NextResponse.json({ unread: 0 });
  }

  // "Delete for me" hides: never badge a hidden conversation.
  const { data: hides } = await supabase
    .from("conversation_hides")
    .select("conversation_id")
    .eq("user_id", user.id)
    .returns<Array<{ conversation_id: string }>>();
  const hiddenIds = new Set((hides ?? []).map((h) => h.conversation_id));
  const convoIds = conversations.map((c) => c.id).filter((id) => !hiddenIds.has(id));
  if (convoIds.length === 0) return NextResponse.json({ unread: 0 });

  const [{ data: recentMessages }, { data: reads }] = await Promise.all([
    supabase
      .from("messages")
      .select("conversation_id, sender_id, created_at")
      .in("conversation_id", convoIds)
      .order("created_at", { ascending: false })
      .limit(200)
      .returns<
        Array<{ conversation_id: string; sender_id: string; created_at: string }>
      >(),
    supabase
      .from("conversation_reads")
      .select("conversation_id, last_read_at")
      .eq("user_id", user.id)
      .in("conversation_id", convoIds)
      .returns<Array<{ conversation_id: string; last_read_at: string }>>(),
  ]);

  const readByConvo = new Map(
    (reads ?? []).map((r) => [r.conversation_id, r.last_read_at]),
  );
  const lastByConvo = new Map<string, { sender_id: string }>();
  for (const m of recentMessages ?? []) {
    if (!lastByConvo.has(m.conversation_id)) lastByConvo.set(m.conversation_id, m);
  }

  let unread = 0;
  for (const m of recentMessages ?? []) {
    if (m.sender_id === user.id) continue;
    // My latest message is the last activity ⇒ everything before it
    // was seen when I replied (same invariant as the inbox row).
    if (lastByConvo.get(m.conversation_id)?.sender_id === user.id) continue;
    const mark = readByConvo.get(m.conversation_id);
    if (!mark || m.created_at > mark) unread++;
  }

  return NextResponse.json({ unread });
}
