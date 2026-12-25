import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { fetchRideTypeAndOwner } from "@/lib/ride-types";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState, EmptyStateLink } from "@/components/ui/empty-state";
import { ChatList, type ChatListItem } from "@/components/chat/chat-list";

export const metadata: Metadata = { title: "Chats" };

interface RideRoute {
  id: string;
  type: "offer" | "get";
  owner_id: string;
  from_city: string;
  from_state: string;
  to_city: string;
  to_state: string;
}

interface ConvoRow {
  id: string;
  ride_id: string | null;
  participant_one: string;
  participant_two: string;
  created_at: string;
  auto_delete_at: string;
}

interface MessageRow {
  id: string;
  conversation_id: string;
  sender_id: string;
  body: string | null;
  image_url: string | null;
  created_at: string;
}

interface ReadRow {
  conversation_id: string;
  last_read_at: string;
}

export default async function MessagesPage() {
  const user = await requireUser("/chat");
  const supabase = await createClient();

  // RLS returns only conversations the user participates in. Newest-first.
  const { data: conversations, error: convosError } = await supabase
    .from("conversations")
    .select("id, ride_id, participant_one, participant_two, created_at, auto_delete_at")
    .order("created_at", { ascending: false })
    .returns<ConvoRow[]>();

  if (convosError) {
    // Without this, a failed query renders "No conversations yet" — telling
    // someone their chat history is gone when it is sitting there fine.
    console.error("[messages] conversation list query failed:", convosError.message, convosError);
  }

  // "Delete for me" hides: drop conversations this user hid. If the
  // hides table isn't there yet (migration pending), this degrades to
  // showing everything rather than an error page.
  const { data: hides } = await supabase
    .from("conversation_hides")
    .select("conversation_id")
    .eq("user_id", user.id)
    .returns<{ conversation_id: string }[]>();
  const hiddenIds = new Set((hides ?? []).map((h) => h.conversation_id));
  const convos = (conversations ?? []).filter((c) => !hiddenIds.has(c.id));

  if (convosError) {
    return (
      <main className="w-full flex-1 px-5 py-4">
        <PageHeader title={
                <span className="inline-flex rounded-full px-3.5 py-[2px] text-[20px] leading-tight">
                  Chats
                </span>
              } align="left" />
        <ChatList
          items={[]}
          emptyState={
            <EmptyState
              tone="danger"
              title="Couldn't load your messages."
              body="Something went wrong on our side. Your conversations are still there — we just can't show them right now."
              action={<EmptyStateLink href="/chat">Try again</EmptyStateLink>}
            />
          }
        />
      </main>
    );
  }

  if (convos.length === 0) {
    return (
      <main className="w-full flex-1 px-5 py-4">
        <PageHeader title={
                <span className="inline-flex rounded-full px-3.5 py-[2px] text-[20px] leading-tight">
                  Chats
                </span>
              } align="left" />
        <ChatList
          items={[]}
          emptyState={
            <EmptyState
              title="No conversations yet."
              action={<EmptyStateLink href="/">Browse rides to start one</EmptyStateLink>}
            />
          }
        />
      </main>
    );
  }

  // Batch-fetch the other participant's name and the ride route.
  const otherIds = [
    ...new Set(
      convos.map((c) =>
        c.participant_one === user.id ? c.participant_two : c.participant_one,
      ),
    ),
  ];
  const rideIds = [...new Set(convos.map((c) => c.ride_id).filter(Boolean))] as string[];
  const convoIds = convos.map((c) => c.id);

  const [
    { data: profiles },
    { data: rides },
    { data: recentMessages, error: messagesError },
    { data: reads },
  ] = await Promise.all([
      otherIds.length
        ? supabase.from("profiles").select("id, display_name, gender").in("id", otherIds)
        : Promise.resolve({ data: [] as { id: string; display_name: string; gender: string | null }[] }),
      rideIds.length
        ? supabase
            .from("rides")
            .select("id, type, owner_id, from_city, from_state, to_city, to_state")
            .in("id", rideIds)
            .returns<RideRoute[]>()
        : Promise.resolve({ data: [] as RideRoute[] }),
      convoIds.length
        ? supabase
            .from("messages")
            .select("id, conversation_id, sender_id, body, image_url, created_at")
            .in("conversation_id", convoIds)
            .order("created_at", { ascending: false })
            .limit(200)
            .returns<MessageRow[]>()
        : Promise.resolve({ data: [] as MessageRow[], error: null }),
      convoIds.length
        ? supabase
            .from("conversation_reads")
            .select("conversation_id, last_read_at")
            .eq("user_id", user.id)
            .in("conversation_id", convoIds)
            .returns<ReadRow[]>()
        : Promise.resolve({ data: [] as ReadRow[] }),
    ]);

  const nameById = new Map((profiles ?? []).map((p) => [p.id, p.display_name]));
  const genderById = new Map((profiles ?? []).map((p) => [p.id, p.gender ?? null]));
  // Ride *type* decides the hail/car inbox split. Rides RLS hides
  // non-active rides from non-owners, so an expired ride would come
  // back typeless and (previously) show under both tabs. Fill those
  // gaps with a coarse id+type-only lookup via the service role —
  // `type` is a public coarse field, never an address column.
  const typeById = new Map((rides ?? []).map((r) => [r.id, r.type]));
  const ownerById = new Map((rides ?? []).map((r) => [r.id, r.owner_id]));
  const missingTypeIds = rideIds.filter((id) => !typeById.has(id));
  if (missingTypeIds.length > 0) {
    const extras = await Promise.all(
      missingTypeIds.map((id) => fetchRideTypeAndOwner(id)),
    );
    missingTypeIds.forEach((id, i) => {
      const fb = extras[i];
      if (fb) {
        typeById.set(id, fb.type);
        ownerById.set(id, fb.ownerId);
      }
    });
  }
  const readByConvo = new Map((reads ?? []).map((r) => [r.conversation_id, r.last_read_at]));

  // recentMessages is newest-first; first hit per convo is the latest.
  const lastByConvo = new Map<string, MessageRow>();
  for (const m of recentMessages ?? []) {
    if (!lastByConvo.has(m.conversation_id)) lastByConvo.set(m.conversation_id, m);
  }

  // Unread per convo: messages from the other side newer than my read mark
  // (no mark yet = everything incoming counts). Computed from the same
  // bounded fetch — volumes stay small (24h auto-delete), exact enough
  // for a badge; the authoritative total stays in `unread_message_count()`.
  const unreadByConvo = new Map<string, number>();
  for (const m of recentMessages ?? []) {
    if (m.sender_id === user.id) continue;
    const mark = readByConvo.get(m.conversation_id);
    if (!mark || m.created_at > mark) {
      unreadByConvo.set(m.conversation_id, (unreadByConvo.get(m.conversation_id) ?? 0) + 1);
    }
  }

  // Empty conversations (no messages — e.g. an opener that failed
  // to send) never list in the inbox. Guarded by the messages query
  // succeeding: on error, show everything rather than nothing.
  const visibleConvos = messagesError
    ? convos
    : convos.filter((c) => lastByConvo.has(c.id));

  const items: ChatListItem[] = visibleConvos.map((c) => {
    const otherId = c.participant_one === user.id ? c.participant_two : c.participant_one;
    const last = lastByConvo.get(c.id);
    return {
      id: c.id,
      ride_id: c.ride_id,
      participant_one: c.participant_one,
      participant_two: c.participant_two,
      created_at: c.created_at,
      otherId,
      otherName: nameById.get(otherId) ?? "A member",
      otherGender: genderById.get(otherId) ?? null,
      rideType: (c.ride_id ? typeById.get(c.ride_id) : undefined) ?? null,
      otherIsOwner: c.ride_id ? ownerById.get(c.ride_id) === otherId : false,
      lastBody: last?.body ?? null,
      lastHasImage: Boolean(last?.image_url),
      lastAt: last?.created_at ?? null,
      lastMine: last ? last.sender_id === user.id : false,
      unread: unreadByConvo.get(c.id) ?? 0,
    };
  });

  return (
    <main className="w-full flex-1 px-5 py-4">
      <PageHeader title={
                <span className="inline-flex rounded-full px-3.5 py-[2px] text-[20px] leading-tight">
                  Chats
                </span>
              } align="left" />
      <ChatList items={items} />
    </main>
  );
}
