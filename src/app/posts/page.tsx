import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { EmptyState } from "@/components/ui/empty-state";
import { RideCard, type RideCardData } from "@/components/rides/ride-card";

export const metadata: Metadata = { title: "My posts" };

/**
 * Your own active posts at ride4ride.com/posts. Same list the account's
 * "My posts" row shows. No dock here — back goes home.
 */
export default async function MyPostsPage() {
  const user = await requireUser("/posts");
  const supabase = await createClient();

  const { data: profile } = await supabase
    .from("profiles")
    .select("display_name")
    .eq("id", user.id)
    .maybeSingle<{ display_name: string }>();

  const { data: rides } = await supabase
    .from("rides")
    .select(
      "id, type, owner_id, created_at, from_city, from_state, to_city, to_state, ride_date, time_mode, ride_time, distance_meters, from_street, to_street, from_airport, description",
    )
    .eq("owner_id", user.id)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(60)
    .returns<RideCardData[]>();

  const list = (rides ?? []).map((r) => ({
    ...r,
    displayName: profile?.display_name ?? "",
  }));

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader title="My posts" backFallback="/" />

      {list.length === 0 ? (
        <EmptyState title="No active posts right now." />
      ) : (
        <ul className="reveal-list mt-4 flex flex-col gap-3 pb-8">
          {list.map((r) => (
            <li key={r.id}>
              <RideCard ride={r} signedIn />
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
