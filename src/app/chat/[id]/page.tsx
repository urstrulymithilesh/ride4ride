import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { ChatThread } from "@/components/chat/chat-thread";
import { PageHeader } from "@/components/ui/page-header";
import { RevealPanel } from "@/components/chat/reveal-panel";
import { ReportButton } from "@/components/safety/report-button";
import { DeleteConversationButton } from "@/components/chat/delete-conversation-button";
import { SafetyMenuButton } from "@/components/chat/safety-menu-button";
import { blockUser, unblockUser } from "@/app/safety/actions";
import { deleteConversation, deleteConversationForMe } from "@/app/chat/actions";
import {
  formatClock,
  formatMiles,
  formatRideWhen,
} from "@/lib/utils/format";
import { HailPersonIcon } from "@/components/places/search-icons";
import { CAR_GLYPH_PATH } from "@/lib/marker-art";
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
  distance_meters: number | null;
  ride_date: string | null;
  time_mode: "asap" | "anytime" | "at";
  ride_time: string | null;
}

export const metadata: Metadata = { title: "Conversation" };

/** Car glyph — same path/viewBox as the dock's car tab. */
function CarIcon() {
  return (
    <svg
      width="42"
      height="30"
      viewBox="113 26 593 424"
      fill="none"
      aria-hidden="true"
      className="shrink-0"
    >
      <path fill="currentColor" fillRule="evenodd" d={CAR_GLYPH_PATH} />
    </svg>
  );
}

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

  // "Delete for me": a conversation this user hid is gone for them,
  // same as one that doesn't exist.
  const { data: hide } = await supabase
    .from("conversation_hides")
    .select("conversation_id")
    .eq("conversation_id", id)
    .eq("user_id", user.id)
    .maybeSingle<{ conversation_id: string }>();
  if (hide) notFound();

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
  ] = await Promise.all([
      supabase
        .from("profiles")
        .select("display_name")
        .eq("id", otherId)
        .maybeSingle<{ display_name: string }>(),
      convo.ride_id
        ? supabase
            .from("rides")
            .select("id, type, owner_id, from_city, from_state, to_city, to_state, distance_meters, ride_date, time_mode, ride_time")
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
    ]);

  const otherName = other?.display_name ?? "The other person";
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

  // Ride summary line: "Today • 5:30 AM" (each part only when the
  // ride carries it), shown as the revealed pill's third line under
  // the owner's addresses. The distance sits left of the route
  // rail instead (rideDistance below).
  const rideDistance = ride ? formatMiles(ride.distance_meters) : null;
  const rideSubtitle = ride
    ? [
        formatRideWhen(ride.ride_date, ride.from_state),
        ride.time_mode === "at" && ride.ride_time
          ? formatClock(ride.ride_time).replace(/\b(am|pm)$/i, (s) =>
              s.toUpperCase(),
            )
          : ride.time_mode === "anytime"
            ? "Anytime"
            : null,
      ]
        .filter(Boolean)
        .join(" • ")
    : "";

  // The other person's role icon in the pill: hail when they need a
  // ride, car when they're driving. The post owner carries the
  // post's type; the responder carries the opposite.
  const otherIsOwner = ride ? ride.owner_id === otherId : false;
  const otherRideType = ride
    ? otherIsOwner
      ? ride.type
      : ride.type === "get"
        ? "offer"
        : "get"
    : null;

  return (
    <main className="fixed inset-y-0 left-1/2 z-30 flex w-full max-w-[480px] -translate-x-1/2 flex-col overflow-hidden bg-app">
      {/* Pinned overlay: header + reveal pill float above the message
          scroller (messages scroll underneath). Pointer-transparent
          except on the controls themselves, so scroll gestures over
          the gaps still reach the list. Height is measured by
          ChatThread to pad the scroller's top. */}
      <div
        id="pinned-top"
        className="pointer-events-none absolute inset-x-0 top-0 z-30 px-5 pt-4"
      >
        <div className="pointer-events-auto relative pb-3">
        <PageHeader
          title={
            <span className="inline-flex max-w-full flex-col items-center gap-0">
              <span aria-hidden="true" className="shrink-0 text-muted">
                {otherRideType === "get" ? (
                  <HailPersonIcon height={30} />
                ) : otherRideType === "offer" ? (
                  <CarIcon />
                ) : null}
              </span>
              <span className="liquid-glass inline-flex max-w-full flex-col items-center rounded-full px-3.5 py-[2px] text-[15px] font-semibold leading-tight text-content">
                <span className="flex max-w-full items-center gap-1">
                  <span className="truncate">{otherName}</span>
                  <svg
                    width="7"
                    height="11"
                    viewBox="0 0 8 12"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                    className="shrink-0"
                  >
                    <path d="M1.5 1.5L6.5 6L1.5 10.5" />
                  </svg>
                </span>
              </span>
            </span>
          }
          backFallback="/chat"
          circledBack
          rightSlot={<SafetyMenuButton />}
        />
        {/* Safety menu: dropdown anchored under the ⋮ button, floating
            over the pinned header — opening it never scrolls the chat. */}
        {!iBlocked ? (
          <div className="pointer-events-auto absolute right-0 top-[calc(100%-10px)] z-40">
            <div id="safety-panel" hidden className="text-xs text-muted">
              <div className="liquid-glass flex w-64 flex-col rounded-[20px] p-1.5">
                <form action={blockUser}>
                  <input type="hidden" name="targetUserId" value={otherId} />
                  <input type="hidden" name="redirectPath" value={`/chat/${id}`} />
                  <button
                    type="submit"
                    className="flex min-h-11 w-full items-center rounded-[14px] px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-white/10"
                  >
                    Block
                  </button>
                </form>
                <ReportButton
                  targetType="user"
                  targetUserId={otherId}
                  label="Report"
                  className="flex min-h-11 w-full items-center rounded-[14px] px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-white/10"
                />
                <DeleteConversationButton
                  conversationId={id}
                  action={deleteConversation}
                  actionForMe={deleteConversationForMe}
                />
              </div>
            </div>
          </div>
        ) : null}
        </div>

        {/* Pinned reveal pill: floats under the header, never scrolls away. */}
        {ride && revealProps ? (
          <div className="pointer-events-auto pt-1.5">
          <RevealPanel
            conversationId={id}
            rideId={ride.id}
            viewerId={revealProps.viewerId}
            ownerId={ride.owner_id}
            currentUserId={user.id}
            otherName={otherName}
            subtitle={rideSubtitle || undefined}
            distance={rideDistance ?? undefined}
            initialReveal={revealProps.initialReveal}
            initialAddresses={revealProps.initialAddresses}
          />
          </div>
        ) : null}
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
        ) : null}
      </div>

      {/* Delete stays reachable when blocked (no safety menu then). */}
      {iBlocked ? (
        <div className="mt-2 pt-1">
          <DeleteConversationButton
            conversationId={id}
            action={deleteConversation}
            actionForMe={deleteConversationForMe}
          />
        </div>
      ) : null}
          </>
        }
        conversationId={id}
        currentUserId={user.id}
        otherUserId={otherId}
        otherName={otherName}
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
