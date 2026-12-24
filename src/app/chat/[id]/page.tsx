import { headers } from "next/headers";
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
import { PhoneLine } from "@/components/chat/phone-line";
import { blockUser, unblockUser } from "@/app/safety/actions";
import { deleteConversation, deleteConversationForMe } from "@/app/chat/actions";
import { PROMPT_NO, PROMPT_OFFER_OWNER, PROMPT_YES } from "@/lib/chat";
import { fetchRideTypeAndOwner } from "@/lib/ride-types";
import { getAuthPhone } from "@/lib/user-phone";
import { drivingDistanceMeters } from "@/lib/geocoding";
import { whenLine } from "@/lib/when-line";
import { formatMiles, formatPhoneDisplay } from "@/lib/utils/format";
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

  // Opening the thread marks it read (drives the dock badge + inbox
  // blink fallback). Server-side with the server clock — the client
  // mount-effect mark proved unreliable (device-clock skew vs DB
  // timestamps left rows unread after opening/replying). Guarded
  // against Link *prefetch* renders via the prefetch request headers
  // so merely viewing the inbox row can't advance the mark.
  // ChatThread's client effect still advances it live for messages
  // arriving while the thread stays open.
  try {
    const hdrs = await headers();
    const isPrefetch =
      hdrs.get("next-router-prefetch") === "1" ||
      hdrs.get("purpose") === "prefetch";
    if (!isPrefetch) {
      await supabase.from("conversation_reads").upsert(
        {
          conversation_id: id,
          user_id: user.id,
          last_read_at: new Date().toISOString(),
        },
        { onConflict: "conversation_id,user_id" },
      );
    }
  } catch {
    // Badge staleness only — never block the thread on it.
  }

  const otherId =
    convo.participant_one === user.id
      ? convo.participant_two
      : convo.participant_one;

  const [
    { data: other },
    { data: rideData },
    { data: messages },
    { data: block },
    { data: peerRead },
  ] = await Promise.all([
      supabase
        .from("profiles")
        .select("display_name, phone")
        .eq("id", otherId)
        .maybeSingle<{ display_name: string; phone: string | null }>(),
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

  // RLS hides expired rides from non-owners: fall back to the coarse
  // type+owner lookup so the role icon/gate still work (same trick
  // as the inbox). Remaining fields stay empty — no address reads.
  // The stored distance rides along: expiry keeps the row (only
  // visibility changes), so the chat keeps showing it for free
  // instead of recomputing via Directions until the chat is purged.
  let ride = rideData;
  if (!ride && convo.ride_id) {
    const fb = await fetchRideTypeAndOwner(convo.ride_id);
    if (fb) {
      ride = {
        id: convo.ride_id,
        type: fb.type,
        owner_id: fb.ownerId,
        from_city: "",
        from_state: fb.fromState,
        to_city: "",
        to_state: "",
        distance_meters: fb.distanceMeters,
        ride_date: fb.rideDate,
        time_mode: fb.timeMode,
        ride_time: fb.rideTime,
      };
    }
  }

  const otherName = other?.display_name ?? "The other person";
  // Only the person giving the ride (driver) gets their number shown:
  // on 'offer' rides that's the owner; on 'get' rides, the starter.
  const otherIsDriver = ride
    ? ride.type === "get"
      ? ride.owner_id !== otherId
      : ride.owner_id === otherId
    : false;
  const otherPhone = otherIsDriver
    ? (formatPhoneDisplay(other?.phone ?? null) ??
      formatPhoneDisplay(await getAuthPhone(otherId)))
    : null;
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

  // Reveal handshake state (rides carry pickup/drop-off locations;
  // the prompt gate decides when they surface).
  let revealProps: {
    viewerId: string;
    initialReveal: { owner_agreed: boolean; viewer_agreed: boolean } | null;
    initialAddresses: { from_address: string; to_address: string } | null;
  } | null = null;
  // Driving-distance fallback for rides whose stored distance_meters
  // is null (older posts): computed server-side via Directions from
  // the RLS-gated coordinates, used only as a display label. Never a
  // straight-line estimate — Directions failure means no label.
  let coordDistanceMeters: number | null = null;

  if (ride) {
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
      // Coordinates stay server-side (only the derived distance label
      // reaches the client) as the distance fallback for null rows.
      supabase
        .from("ride_locations")
        .select("from_address, to_address, from_lat, from_lng, to_lat, to_lng")
        .eq("ride_id", ride.id)
        .maybeSingle<{
          from_address: string;
          to_address: string;
          from_lat: number | null;
          from_lng: number | null;
          to_lat: number | null;
          to_lng: number | null;
        }>(),
    ]);

    if (
      ride.distance_meters == null &&
      addresses &&
      addresses.from_lat != null &&
      addresses.from_lng != null &&
      addresses.to_lat != null &&
      addresses.to_lng != null
    ) {
      coordDistanceMeters = await drivingDistanceMeters(
        { lat: addresses.from_lat, lng: addresses.from_lng },
        { lat: addresses.to_lat, lng: addresses.to_lng },
      );
    }

    // Reveal state is per ride+viewer, so a reveal from an earlier
    // conversation on this same ride would leak into a fresh chat
    // where the owner hasn't answered yet. Only show it once the
    // owner's reveal prompt exists in THIS conversation.
    const ownerPromptSent = initialMessages.some(
      (m) =>
        m.sender_id === ride.owner_id &&
        (m.body === PROMPT_YES || m.body === PROMPT_OFFER_OWNER),
    );
    const effectivelyRevealed =
      reveal?.owner_agreed && reveal?.viewer_agreed && ownerPromptSent;

    revealProps = {
      viewerId,
      initialReveal: effectivelyRevealed ? (reveal ?? null) : null,
      initialAddresses: effectivelyRevealed ? (addresses ?? null) : null,
    };

    // Heal threads where the owner already sent their reveal prompt
    // ("Yes, I do." / "Are you still available?") before auto-reveal
    // existed/was applied: the prompt in the history is the
    // authorization, so set both flags now (RPC first, then the
    // verified fallback). The panel flips live via realtime.
    const alreadyRevealed =
      reveal?.owner_agreed && reveal?.viewer_agreed;
    if (
      !alreadyRevealed &&
      initialMessages.some(
        (m) =>
          m.sender_id === ride.owner_id &&
          (m.body === PROMPT_YES || m.body === PROMPT_OFFER_OWNER),
      )
    ) {
      const { error: revErr } = await supabase.rpc(
        "auto_reveal_conversation",
        { p_conversation_id: id },
      );
      if (revErr) {
        try {
          const { autoRevealWithAdmin } = await import(
            "@/lib/reveal-fallback"
          );
          await autoRevealWithAdmin({
            rideId: ride.id,
            ownerId: ride.owner_id,
            viewerId,
          });
        } catch {
          // Advisory heal — never block the thread on it.
        }
      }
    }
  }

  // Ride summary line: "Today • 5:30 AM" (each part only when the
  // ride carries it), shown as the revealed pill's third line under
  // the owner's addresses. The distance sits left of the route
  // rail instead (rideDistance below).
  const rideDistance = ride
    ? formatMiles(ride.distance_meters ?? coordDistanceMeters)
    : null;
  // Same timing line as the cards (whenLine): asap stands alone as
  // "AS SOON AS POSSIBLE" (rendered red, like ride-list-card);
  // otherwise "Day · Time". The previous hand-rolled subtitle dropped
  // asap entirely and mislabeled fallback rides "Today • Anytime".
  const rideSubtitle = ride ? whenLine(ride) : "";
  const subtitleUrgent = ride?.time_mode === "asap";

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

  // Prompt gate: pending until the owner answers with their prompt
  // (get: Yes/No — No locks forever; offer: their availability
  // prompt). Derived from the initial page; ChatThread re-derives
  // it live from new messages.
  const viewerIsOwner = ride ? ride.owner_id === user.id : false;
  const starterId = ride
    ? convo.participant_one === ride.owner_id
      ? convo.participant_two
      : convo.participant_one
    : null;
  const promptGate: "pending" | "locked" | null = (() => {
    if (!ride || !starterId) return null;
    const ownerMsgs = initialMessages.filter(
      (m) => m.sender_id === ride.owner_id,
    );
    if (ride.type === "get") {
      const lastOwnerPrompt = [...ownerMsgs]
        .reverse()
        .find((m) => m.body === PROMPT_NO || m.body === PROMPT_OFFER_OWNER);
      if (lastOwnerPrompt?.body === PROMPT_NO) return "locked";
      if (
        ownerMsgs.length === 0 &&
        initialMessages.some((m) => m.sender_id === starterId)
      ) {
        return "pending";
      }
      return null;
    }
    // offer: pending until the owner sends their prompt
    return ownerMsgs.length === 0 ? "pending" : null;
  })();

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
                <span className="truncate">{otherName}</span>
                <PhoneLine
                  phone={otherPhone}
                  rideId={ride?.id ?? ""}
                  viewerId={revealProps?.viewerId ?? user.id}
                  initiallyRevealed={Boolean(
                    revealProps?.initialReveal?.owner_agreed &&
                      revealProps?.initialReveal?.viewer_agreed,
                  )}
                />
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
            subtitleUrgent={subtitleUrgent}
            distance={rideDistance ?? undefined}
            initialReveal={revealProps.initialReveal}
            initialAddresses={revealProps.initialAddresses}
            gate={promptGate}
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
        rideType={ride?.type ?? null}
        viewerIsOwner={viewerIsOwner}
      />
    </main>
  );
}
