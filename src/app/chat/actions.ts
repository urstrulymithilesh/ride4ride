"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUser } from "@/lib/auth";
import {
  CHAT_BUCKET,
  isAllowedImagePath,
  MAX_MESSAGE_LENGTH,
} from "@/lib/chat";
import type { Message, RideReveal } from "@/types";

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
    }
  }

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
      await sendPushToUser(otherId, {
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
