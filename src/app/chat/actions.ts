"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import {
  CHAT_BUCKET,
  isAllowedImagePath,
  MAX_MESSAGE_LENGTH,
  PROMPT_CLOSING,
  PROMPT_NO,
  PROMPT_OFFER_OWNER,
  PROMPT_YES,
} from "@/lib/chat";
import type { Message, RideReveal } from "@/types";
import { drivingDistanceMeters } from "@/lib/geocoding";
import { fetchRideTypeAndOwner } from "@/lib/ride-types";
import { formatMiles } from "@/lib/utils/format";

/**
 * Start (or resume) a 1:1 conversation with a ride's owner, then go to it.
 * Used as a <form action>. Requires sign-in; the RPC rejects self-messaging.
 *
 * One-tap quick message (v3 pilot): the pin sheet pre-fills a short opener
 * ("Do you still need ride?" / "Do you still offer a ride?") that the
 * responder can edit before sending. It arrives as the first message of a
 * brand-new conversation; on a resume it rides along as ?draft= so nothing
 * typed is lost. With no usable body, the canned copy goes in instead, and
 * if its insert fails (e.g. a block landed mid-tap) the chat still opens
 * and the user types manually.
 */
export async function startConversation(formData: FormData): Promise<void> {
  const user = await getUser();
  const rideId = String(formData.get("rideId") ?? "");
  if (!user) redirect(`/login?redirectTo=/`);
  if (!rideId) redirect("/");

  const supabase = await createClient();

  const { data: ride } = await supabase
    .from("rides")
    .select("type")
    .eq("id", rideId)
    .maybeSingle<{ type: "offer" | "get" }>();

  const { data, error } = await supabase.rpc("get_or_create_conversation", {
    p_ride_id: rideId,
  });

  // No detail page to land on (removed pending redesign): failures
  // return to the feed, where the user can retry. Logged server-side:
  // otherwise a failed tap looks exactly like "nothing happened".
  if (error || !data) {
    console.error(
      "[startConversation] get_or_create_conversation failed:",
      error?.message ?? "no data",
      { rideId },
    );
    redirect(`/`);
  }
  const conversationId = data as string;

  // Messaging again un-hides: a "Delete for me" hide would otherwise
  // 404 the thread forever (the resume lands on a hidden row), making
  // the person unreachable from the post sheet after deleting the chat.
  const { error: unhideError } = await supabase
    .from("conversation_hides")
    .delete()
    .eq("conversation_id", conversationId)
    .eq("user_id", user.id);
  if (unhideError) {
    console.error("[startConversation] unhide failed:", unhideError.message, {
      conversationId,
    });
  }

  // Send the opener only into an empty conversation. A double-tap
  // can theoretically pass this check twice; the submit button disables
  // while pending, which makes that a deliberate double-click, not drift.
  const { data: existing } = await supabase
    .from("messages")
    .select("id")
    .eq("conversation_id", conversationId)
    .limit(1);
  const custom = String(formData.get("body") ?? "").trim();
  const usableCustom =
    custom.length > 0 && custom.length <= MAX_MESSAGE_LENGTH
      ? custom
      : null;
  let openerDeletedConversation = false;
  if (existing && existing.length === 0 && ride) {
    const opener =
      usableCustom ??
      (ride.type === "get"
        ? "Hi! I saw your ride request and I can drive this route. Is it still open?"
        : "Hi! I saw your ride post and I'd love a seat. Is it still available?");
    // Swallowed on purpose (see docblock): a failed opener must never
    // block opening the chat. Still logged so an empty new chat is
    // diagnosable instead of mysterious.
    const { error: openerError } = await supabase.from("messages").insert({
      conversation_id: conversationId,
      sender_id: user.id,
      body: opener,
    });
    if (openerError) {
      console.error("[startConversation] opener insert failed:", openerError.message, {
        conversationId,
      });
      // An empty conversation is dead weight (blank inbox row):
      // delete it outright when it's still empty (rechecked here).
      const { data: stillEmpty } = await supabase
        .from("messages")
        .select("id")
        .eq("conversation_id", conversationId)
        .limit(1);
      if (stillEmpty && stillEmpty.length === 0) {
        await supabase.from("conversations").delete().eq("id", conversationId);
        openerDeletedConversation = true;
      }
    }
  }

  if (openerDeletedConversation) redirect("/");
  redirect(
    usableCustom && existing && existing.length > 0
      ? `/chat/${conversationId}?draft=${encodeURIComponent(usableCustom)}`
      : `/chat/${conversationId}`,
  );
}

export interface SendResult {
  error?: string;
  message?: Message;
}

/**
 * Insert a chat message. Server-side validation complements the client:
 *  - must have text and/or an image
 *  - text length bound
 *  - image path must be an allowed image type inside this conversation's folder
 * RLS enforces that the sender is a participant of the conversation.
 */
export async function sendMessage(input: {
  conversationId: string;
  body: string;
  imagePath: string | null;
  /** Optional quoted message id; must belong to this conversation. */
  replyToId?: string | null;
}): Promise<SendResult> {
  const user = await getUser();
  if (!user) return { error: "You're not signed in." };

  const text = (input.body ?? "").trim();
  const hasImage = Boolean(input.imagePath);

  if (!text && !hasImage) return { error: "Message can't be empty." };
  if (text.length > MAX_MESSAGE_LENGTH)
    return { error: `Message must be ${MAX_MESSAGE_LENGTH} characters or fewer.` };
  if (
    input.imagePath &&
    !isAllowedImagePath(input.imagePath, input.conversationId)
  ) {
    return { error: "Only image files are allowed." };
  }

  const supabase = await createClient();

  // Reply target must exist in THIS conversation (session client, so
  // RLS already hides anything the caller isn't a participant of).
  const replyToId = input.replyToId || null;
  if (replyToId) {
    const { data: target, error: targetError } = await supabase
      .from("messages")
      .select("conversation_id")
      .eq("id", replyToId)
      .maybeSingle<{ conversation_id: string }>();
    if (targetError || !target || target.conversation_id !== input.conversationId) {
      return { error: "Couldn't reply to that message." };
    }
  }

  // Spam control (T-3): 60 sends per 5 min per user. FAIL-OPEN at every
  // layer — a broken limiter (missing package, DB hiccup) must never
  // break real conversation; RLS + block/ban policies still apply.
  // Dynamically imported so this module's load graph stays exactly the
  // session-client + validation it has always been.
  let allowed = true;
  try {
    const { takeUserRateLimit } = await import("@/lib/rate-limit");
    allowed = await takeUserRateLimit("chat_send", user.id);
  } catch (e) {
    console.error("[sendMessage] rate-limit check skipped:", (e as Error)?.message ?? e);
    allowed = true;
  }
  if (!allowed) return { error: "You're sending too fast. Please wait a bit." };

  // Prompt gate: on 'get' rides until the owner answers Yes/No the
  // starter can't send and the owner can only send those prompts
  // ("No" closes the conversation for both); on 'offer' rides until
  // the owner sends their prompt, each side can only send theirs.
  // Lookups
  // are best-effort — a missing ride/conversation row just skips the
  // gate (RLS still applies to the insert itself). Never logs bodies.
  let isPromptYes = false;
  let autoRevealIds: { rideId: string; ownerId: string; viewerId: string } | null =
    null;
  try {
    const { data: convo } = await supabase
      .from("conversations")
      .select("participant_one, participant_two, ride_id")
      .eq("id", input.conversationId)
      .maybeSingle<{
        participant_one: string;
        participant_two: string;
        ride_id: string | null;
      }>();
    if (convo?.ride_id) {
      const [{ data: ride }, { data: msgs }] = await Promise.all([
        supabase
          .from("rides")
          .select("type, owner_id")
          .eq("id", convo.ride_id)
          .maybeSingle<{ type: string; owner_id: string }>(),
        supabase
          .from("messages")
          .select("sender_id, body, created_at")
          .eq("conversation_id", input.conversationId),
      ]);
      if (
        (ride?.type === "get" || ride?.type === "offer") &&
        ride.owner_id &&
        (convo.participant_one === ride.owner_id ||
          convo.participant_two === ride.owner_id)
      ) {
        const ownerId = ride.owner_id;
        const starterId =
          convo.participant_one === ownerId
            ? convo.participant_two
            : convo.participant_one;
        const list = [
          ...((msgs ?? []) as {
            sender_id: string;
            body: string | null;
            created_at?: string;
          }[]),
        ].sort((a, b) => (a.created_at ?? "").localeCompare(b.created_at ?? ""));
        const ownerMsgs = list.filter((m) => m.sender_id === ownerId);
        const starterMsgs = list.filter((m) => m.sender_id === starterId);

        if (ride.type === "get") {
          // Locked while the owner's latest prompt is "No". Two
          // one-time exceptions: the starter's closing acknowledgement
          // after the No, and the owner's "Are you still available?"
          // reopen prompt after that closing (which also re-reveals).
          const lastOwnerPrompt = [...ownerMsgs]
            .reverse()
            .find((m) => m.body === PROMPT_NO || m.body === PROMPT_OFFER_OWNER);
          if (lastOwnerPrompt?.body === PROMPT_NO) {
            const alreadyClosing = list.some(
              (m) => m.sender_id === starterId && m.body === PROMPT_CLOSING,
            );
            const isStarterClosing =
              user.id === starterId &&
              text === PROMPT_CLOSING &&
              !alreadyClosing;
            const isOwnerReopen =
              user.id === ownerId && text === PROMPT_OFFER_OWNER;
            if (!isStarterClosing && !isOwnerReopen) {
              return { error: "This conversation is closed." };
            }
            if (isOwnerReopen) {
              isPromptYes = true;
              autoRevealIds = {
                rideId: convo.ride_id,
                ownerId,
                viewerId: starterId,
              };
            }
          }
          const pending = ownerMsgs.length === 0 && starterMsgs.length > 0;
          if (pending) {
            if (user.id === starterId) {
              return { error: "Waiting for the other person to respond." };
            }
            if (user.id === ownerId && text !== PROMPT_YES && text !== PROMPT_NO) {
              return { error: "Please choose one of the response options." };
            }
          }
          if (user.id === ownerId && text === PROMPT_YES) {
            isPromptYes = true;
            autoRevealIds = {
              rideId: convo.ride_id,
              ownerId,
              viewerId: starterId,
            };
          }
        } else {
          // Offer flow: until the owner sends their prompt, the
          // starter can only send their canned prompt and the owner
          // can only send theirs (after the starter's first message).
          if (ownerMsgs.length === 0) {
            if (user.id === starterId) {
              return { error: "Waiting for the other person to respond." };
            }
            if (user.id === ownerId) {
              if (starterMsgs.length === 0) {
                return { error: "Waiting for the other person to respond." };
              }
              if (text !== PROMPT_OFFER_OWNER) {
                return { error: "Please choose one of the response options." };
              }
            }
          }
          if (user.id === ownerId && text === PROMPT_OFFER_OWNER) {
            isPromptYes = true;
            autoRevealIds = {
              rideId: convo.ride_id,
              ownerId,
              viewerId: starterId,
            };
          }
        }
      }
    }
  } catch {
    // Gate lookup is best-effort; the insert below still runs under RLS.
  }

  const { data, error } = await supabase
    .from("messages")
    .insert({
      conversation_id: input.conversationId,
      sender_id: user.id,
      body: text || null,
      image_url: input.imagePath || null,
      // Omitted entirely for plain messages so sending keeps working
      // on a database that hasn't applied 0038 yet.
      ...(replyToId ? { reply_to_id: replyToId } : {}),
    })
    .select("id, conversation_id, sender_id, body, image_url, reply_to_id, edited_at, created_at, auto_delete_at")
    .single<Message>();

  if (error) return { error: "Couldn't send the message. Please try again." };

  // Owner answered "Yes, I do." on a 'get' ride: auto-reveal both
  // addresses, then share the starter's phone if they opted in.
  // Best-effort — the message itself is already stored.
  if (isPromptYes) {
    try {
      const { error: revErr } = await supabase.rpc("auto_reveal_conversation", {
        p_conversation_id: input.conversationId,
      });
      if (revErr) {
        console.error("[sendMessage] auto-reveal failed:", revErr.message, {
          conversationId: input.conversationId,
        });
        // Migration 0058 not applied yet: fall back to the verified
        // server-side flag update (prompt + owner already checked).
        if (autoRevealIds) {
          try {
            const { autoRevealWithAdmin } = await import(
              "@/lib/reveal-fallback"
            );
            await autoRevealWithAdmin(autoRevealIds);
          } catch {
            // Advisory only — never block the send.
          }
        }
      } else {
        const { error: shareErr } = await supabase.rpc("share_initiator_phone", {
          p_conversation_id: input.conversationId,
        });
        if (shareErr) {
          console.error("[sendMessage] phone share failed:", shareErr.message, {
            conversationId: input.conversationId,
          });
        }
      }
    } catch {
      // Advisory only — never block the send.
    }
  }

  // Best-effort push to the other participant. Generic copy only — never
  // message content (push services are third parties, P-1). Never blocks.
  try {
    const { data: convo } = await supabase
      .from("conversations")
      .select("participant_one, participant_two")
      .eq("id", input.conversationId)
      .maybeSingle<{ participant_one: string; participant_two: string }>();
    const otherId =
      convo?.participant_one === user.id ? convo?.participant_two : convo?.participant_one;
    if (otherId) {
      const { sendPushToUser } = await import("@/lib/push");
      void sendPushToUser(otherId, {
        title: "New message",
        body: "You have a new message on Ride4Ride.",
        url: `/chat/${input.conversationId}`,
        tag: `chat-${input.conversationId}`,
      });
    }
  } catch {
    // Push is advisory — the message is already stored.
  }

  return { message: data };
}

export interface RevealResult {
  error?: string;
  reveal?: RideReveal;
}

/**
 * Delete a conversation the caller participates in (RLS hides others'
 * conversations, so a miss just redirects home). Images go first via
 * the session client (Storage RLS: participants may delete), then the
 * row — messages cascade. Best-effort on images: a failed cleanup is
 * logged, never allowed to block the delete the user asked for.
 */
export async function deleteConversation(formData: FormData): Promise<void> {
  const user = await getUser();
  const conversationId = String(formData.get("conversationId") ?? "");
  if (!user) redirect(`/login?redirectTo=/chat`);
  if (!conversationId) redirect("/chat");

  const supabase = await createClient();

  const { data: convo } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle<{ id: string }>();
  if (!convo) redirect("/chat");

  try {
    const { data: files } = await supabase.storage.from(CHAT_BUCKET).list(conversationId);
    const paths = (files ?? []).map((f) => `${conversationId}/${f.name}`);
    if (paths.length > 0) {
      const { error: removeError } = await supabase.storage.from(CHAT_BUCKET).remove(paths);
      if (removeError) {
        console.error("[deleteConversation] image cleanup failed:", removeError.message, {
          conversationId,
        });
      }
    }
  } catch (e) {
    console.error("[deleteConversation] image cleanup threw:", (e as Error)?.message ?? e, {
      conversationId,
    });
  }

  const { error } = await supabase.from("conversations").delete().eq("id", conversationId);
  if (error) {
    console.error("[deleteConversation] delete failed:", error.message, { conversationId });
  }
  redirect("/chat");
}

/**
 * "Delete for me": hide the conversation for the caller only. Inserts
 * a per-user hide row (RLS: own user only, and only for a
 * conversation they participate in); the row, messages, and images
 * stay for the other participant. The inbox filters hides out and
 * the thread page 404s for a hidden conversation.
 */
export async function deleteConversationForMe(formData: FormData): Promise<void> {
  const user = await getUser();
  const conversationId = String(formData.get("conversationId") ?? "");
  if (!user) redirect(`/login?redirectTo=/chat`);
  if (!conversationId) redirect("/chat");

  const supabase = await createClient();

  const { data: convo } = await supabase
    .from("conversations")
    .select("id")
    .eq("id", conversationId)
    .maybeSingle<{ id: string }>();
  if (!convo) redirect("/chat");

  const { error } = await supabase
    .from("conversation_hides")
    .upsert(
      { conversation_id: conversationId, user_id: user.id },
      { onConflict: "conversation_id,user_id" },
    );
  if (error) {
    console.error("[deleteConversationForMe] hide failed:", error.message, {
      conversationId,
    });
  }
  redirect("/chat");
}

/**
 * Set the caller's OWN agreement to reveal addresses for the ride tied to a
 * conversation. Either party can request (first to agree) and the other
 * confirms (second to agree). Mutual agreement flips `agreed`, at which point
 * the ride_locations RLS lets the viewer read the addresses — enforced by the
 * database, not this action. Passing `agree: false` withdraws consent.
 */
export async function setRevealAgreement(
  conversationId: string,
  agree: boolean,
): Promise<RevealResult> {
  const user = await getUser();
  if (!user) return { error: "You're not signed in." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("set_ride_reveal", {
    p_conversation_id: conversationId,
    p_agree: agree,
  });

  if (error) return { error: "Couldn't update the reveal request." };
  const reveal = (Array.isArray(data) ? data[0] : data) as RideReveal;
  return { reveal };
}

/**
 * Undo an auto-reveal: called when the owner unsends their reveal
 * prompt ("Yes, I do." / "Are you still available?"). Clears the
 * caller's own consent flag, which flips `agreed` back to false —
 * the route pill and driver phone line vanish and the prompt gate
 * closes again (derived from the remaining messages).
 */
export async function revokeAutoReveal(
  conversationId: string,
): Promise<{ error?: string }> {
  const user = await getUser();
  if (!user) return { error: "You're not signed in." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_ride_reveal", {
    p_conversation_id: conversationId,
    p_agree: false,
  });
  if (error) {
    console.error("[revokeAutoReveal] failed:", error.message, {
      conversationId,
    });
    return { error: "Couldn't undo the reveal. Please try again." };
  }
  return {};
}

/**
 * Per-conversation phone-share toggle, starter only (enforced in the
 * RPC): when on — or when the starter's global profile flag is on —
 * their phone number is posted to the chat when the owner answers
 * the prompt. Returns a friendly error instead of throwing so the
 * thread toggle can surface it.
 */
export async function setInitiatorSharePhone(
  conversationId: string,
  enabled: boolean,
): Promise<{ error?: string }> {
  const user = await getUser();
  if (!user) return { error: "You're not signed in." };

  const supabase = await createClient();
  const { error } = await supabase.rpc("set_initiator_share_phone", {
    p_conversation_id: conversationId,
    p_enabled: enabled,
  });
  if (error) {
    console.error("[setInitiatorSharePhone] failed:", error.message, {
      conversationId,
    });
    return { error: "Couldn't update sharing. Please try again." };
  }
  return {};
}

/**
 * Distance label fallback for the revealed route pill when the ride
 * row has no stored distance_meters (older posts / offer rows).
 * ride_locations is RLS-gated to the owner + agreed viewers, so this
 * returns a label only once the route is revealed to the caller;
 * coordinates never leave the server. Used by RevealPanel for the
 * live-flip case (page loaded before reveal, coords unreadable then).
 */
export async function getRouteDistanceLabel(
  rideId: string,
): Promise<string | null> {
  const user = await getUser();
  if (!user) return null;
  const supabase = await createClient();
  // Stored distance wins: never spend a Directions request when the
  // post already carries one from creation time.
  const { data: ride } = await supabase
    .from("rides")
    .select("distance_meters")
    .eq("id", rideId)
    .maybeSingle<{ distance_meters: number | null }>();
  if (ride?.distance_meters != null) {
    return formatMiles(ride.distance_meters);
  }
  // Expired ride + non-owner: RLS hid the row above, but the stored
  // distance survives with it until the chat is purged. Participants
  // only may read that one public-safe field via the coarse-fields
  // fallback instead of spending a Directions request; anyone else,
  // and genuinely null distances, fall through to the RLS-gated
  // coordinate path below.
  const { data: convo } = await supabase
    .from("conversations")
    .select("id")
    .eq("ride_id", rideId)
    .or(`participant_one.eq.${user.id},participant_two.eq.${user.id}`)
    .limit(1);
  if (convo?.length) {
    const fb = await fetchRideTypeAndOwner(rideId);
    if (fb?.distanceMeters != null) {
      return formatMiles(fb.distanceMeters);
    }
  }
  const { data } = await supabase
    .from("ride_locations")
    .select("from_lat, from_lng, to_lat, to_lng")
    .eq("ride_id", rideId)
    .maybeSingle<{
      from_lat: number | null;
      from_lng: number | null;
      to_lat: number | null;
      to_lng: number | null;
    }>();
  if (
    !data ||
    data.from_lat == null ||
    data.from_lng == null ||
    data.to_lat == null ||
    data.to_lng == null
  ) {
    return null;
  }
  // Driving distance only — never a straight-line estimate.
  return formatMiles(
    await drivingDistanceMeters(
      { lat: data.from_lat, lng: data.from_lng },
      { lat: data.to_lat, lng: data.to_lng },
    ),
  );
}
