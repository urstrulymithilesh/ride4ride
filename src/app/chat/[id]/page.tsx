import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ChatThread } from "@/components/chat/chat-thread";
import { PageHeader } from "@/components/ui/page-header";
import { RevealPanel } from "@/components/chat/reveal-panel";
import { ReportButton } from "@/components/safety/report-button";
import { DeleteConversationButton } from "@/components/chat/delete-conversation-button";
import { NicknameForm } from "@/components/chat/nickname-form";
import { SafetyMenuButton } from "@/components/chat/safety-menu-button";
import { blockUser, unblockUser } from "@/app/safety/actions";
import { deleteConversation } from "@/app/chat/actions";
import type {
  Conversation,
  Message,
  MessageReaction,
} from "@/types";

interface RideForChat {
  id: string;
  type: "offer" | "get";
  owner_id: string;
  from_city: string;
  from_state: string;
  to_city: string;
  to_state: string;
}

export const metadata: Metadata = { title: "Conversation" };

export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ draft?: string }>;
}) {
  const { id } = await params;
  const { draft } = await searchParams;
  const user = await requireUser(`/chat/${id}`);
  const supabase = await createClient();

  // RLS hides conversations the user isn't part of => notFound.
  const { data: convo, error: convoError } = await supabase
    .from("conversations")
    .select("id, ride_id, participant_one, participant_two, created_at, auto_delete_at")
    .eq("id", id)
    .maybeSingle<Conversation>();

  // A failed query must not fall through to notFound(): that would tell the
  // user this conversation no longer exists, when it may be intact and only
  // the read failed. Throw so error.tsx renders a real error instead.
  if (convoError) {
    console.error("[messages/:id] conversation query failed:", convoError.message, convoError);
    throw new Error("Couldn't load this conversation.");
  }

  if (!convo) notFound();

  // Capture my previous read mark BEFORE this visit advances it —
  // the thread uses it to draw the "New messages" divider.
  let initialSelfReadAt: string | null = null;
  try {
    const { data: ownRead } = await supabase
      .from("conversation_reads")
      .select("last_read_at")
      .eq("conversation_id", id)
      .eq("user_id", user.id)
      .maybeSingle<{ last_read_at: string }>();
    initialSelfReadAt = ownRead?.last_read_at ?? null;
  } catch {
    // Divider just won't render; never block the thread on this.
  }

  // Opening the thread marks it read (drives the dock badge). Awaited:
  // a failed mark only leaves the badge stale, never blocks chat.
  // RLS restricts the row to (this conversation, this user).
  try {
    const { error: readError } = await supabase
      .from("conversation_reads")
      .upsert(
        { conversation_id: id, user_id: user.id, last_read_at: new Date().toISOString() },
        { onConflict: "conversation_id,user_id" },
      );
    if (readError) {
      console.error("[messages/:id] mark-read failed:", readError.message);
    }
  } catch {
    // Badge staleness only — never block the thread on this.
  }

  const otherId =
    convo.participant_one === user.id
      ? convo.participant_two
      : convo.participant_one;

  const [
    { data: other },
    { data: ride },
    { data: messages },
    { data: block },
    { data: peerRead },
    { data: ownNickname },
  ] = await Promise.all([
      supabase
        .from("profiles")
        .select("display_name")
        .eq("id", otherId)
        .maybeSingle<{ display_name: string }>(),
      convo.ride_id
        ? supabase
            .from("rides")
            .select("id, type, owner_id, from_city, from_state, to_city, to_state")
            .eq("id", convo.ride_id)
            .maybeSingle<RideForChat>()
        : Promise.resolve({ data: null }),
      // Latest 50-first page (desc + limit), reversed below into
      // chronological order. Asc-limit would silently drop the newest
      // messages in any thread past the cap.
      supabase
        .from("messages")
        .select("id, conversation_id, sender_id, body, image_url, reply_to_id, edited_at, created_at, auto_delete_at")
        .eq("conversation_id", id)
        .order("created_at", { ascending: false })
        .limit(200)
        .returns<Message[]>(),
      // Have I blocked the other person? (I can only see my own blocks.)
      supabase
        .from("blocks")
        .select("blocked_id")
        .eq("blocker_id", user.id)
        .eq("blocked_id", otherId)
        .maybeSingle(),
      // Peer's read mark for "Seen" receipts (0036: participants may
      // read each other's mark; writes stay own-rows-only).
      supabase
        .from("conversation_reads")
        .select("last_read_at")
        .eq("conversation_id", id)
        .eq("user_id", otherId)
        .maybeSingle<{ last_read_at: string }>(),
      supabase
        .from("conversation_nicknames")
        .select("nickname")
        .eq("conversation_id", id)
        .eq("user_id", user.id)
        .maybeSingle<{ nickname: string }>(),
    ]);

  const otherName = other?.display_name ?? "The other person";
  // My private nickname for them (0049) wins for display everywhere
  // in my own thread; the real name stays as the form placeholder.
  const displayName = ownNickname?.nickname ?? otherName;
  const iBlocked = Boolean(block);
  const initialMessages = [...(messages ?? [])].reverse();
  const initialHasOlder = (messages ?? []).length >= 200;

  // Reactions on the loaded page (0039 RLS: participants only).
  const loadedIds = initialMessages.map((m) => m.id);
  const { data: reactions } = loadedIds.length
    ? await supabase
        .from("message_reactions")
        .select("message_id, user_id, emoji")
        .in("message_id", loadedIds)
        .returns<MessageReaction[]>()
    : { data: [] as MessageReaction[] };

  // Reveal handshake state (only for 'get' rides, which have addresses).
  let revealProps: {
    viewerId: string;
    initialReveal: { owner_agreed: boolean; viewer_agreed: boolean } | null;
    initialAddresses: { from_address: string; to_address: string } | null;
  } | null = null;

  if (ride && ride.type === "get") {
    const viewerId =
      convo.participant_one === ride.owner_id
        ? convo.participant_two
        : convo.participant_one;

    const [{ data: reveal }, { data: addresses }] = await Promise.all([
      supabase
        .from("ride_reveals")
        .select("owner_agreed, viewer_agreed")
        .eq("ride_id", ride.id)
        .eq("viewer_id", viewerId)
        .maybeSingle<{ owner_agreed: boolean; viewer_agreed: boolean }>(),
      // RLS returns this only to the owner or an agreed viewer; null otherwise.
      supabase
        .from("ride_locations")
        .select("from_address, to_address")
        .eq("ride_id", ride.id)
        .maybeSingle<{ from_address: string; to_address: string }>(),
    ]);

    revealProps = {
      viewerId,
      initialReveal: reveal ?? null,
      initialAddresses: addresses ?? null,
    };
  }

  return (
    <main className="fixed inset-y-0 left-1/2 z-30 flex w-full max-w-[480px] -translate-x-1/2 flex-col overflow-hidden bg-app px-5 pt-4">
      <div className="border-b border-hairline pb-3">
        <PageHeader
          title={displayName}
          backFallback="/chat"
          rightSlot={<SafetyMenuButton />}
        />
      </div>

      <ChatThread
        topContent={
          <>
      {/* Safety controls */}
      <div className="mt-2">
        {iBlocked ? (
          <div className="card flex flex-wrap items-center justify-between gap-2 border-danger bg-danger-soft !p-3 text-xs">
            <span className="text-content">
              You blocked this person. Messaging is paused.
            </span>
            <form action={unblockUser}>
              <input type="hidden" name="targetUserId" value={otherId} />
              <input type="hidden" name="redirectPath" value={`/chat/${id}`} />
              <button
                type="submit"
                className="inline-flex min-h-11 items-center font-medium text-primary"
              >
                unblock
              </button>
            </form>
          </div>
        ) : (
          <div id="safety-panel" hidden className="text-xs text-muted">
            <div className="card mt-1 flex flex-col gap-2 !p-3">
              <form action={blockUser}>
                <input type="hidden" name="targetUserId" value={otherId} />
                <input type="hidden" name="redirectPath" value={`/chat/${id}`} />
                <button
                  type="submit"
                  className="inline-flex min-h-11 items-center font-medium text-danger"
                >
                  Block this person
                </button>
              </form>
              <ReportButton targetType="user" targetUserId={otherId} label="Report this person" />
              <div className="border-t border-hairline pt-2">
                <NicknameForm
                  conversationId={id}
                  userId={user.id}
                  otherName={otherName}
                  initialNickname={ownNickname?.nickname ?? null}
                />
              </div>
              <div className="border-t border-hairline pt-1">
                <DeleteConversationButton conversationId={id} action={deleteConversation} />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Delete stays reachable when blocked (no safety menu then). */}
      {iBlocked ? (
        <div className="mt-2 border-t border-hairline pt-1">
          <DeleteConversationButton conversationId={id} action={deleteConversation} />
        </div>
      ) : null}

      {ride && revealProps ? (
        <div className="pt-4">
          <RevealPanel
            conversationId={id}
            rideId={ride.id}
            viewerId={revealProps.viewerId}
            ownerId={ride.owner_id}
            currentUserId={user.id}
            otherName={displayName}
            initialReveal={revealProps.initialReveal}
            initialAddresses={revealProps.initialAddresses}
          />
        </div>
      ) : null}
          </>
        }
        conversationId={id}
        currentUserId={user.id}
        otherUserId={otherId}
        otherName={displayName}
        initialMessages={initialMessages}
        initialReactions={reactions ?? []}
        initialHasOlder={initialHasOlder}
        blocked={iBlocked}
        initialSelfReadAt={initialSelfReadAt}
        initialPeerReadAt={peerRead?.last_read_at ?? null}
        initialDraft={typeof draft === "string" ? draft.slice(0, 1000) : ""}
      />
    </main>
  );
}
