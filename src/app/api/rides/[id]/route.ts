import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Public ride summary for the pin sheet. Only active posts, only
 * coarse fields — exact addresses never leave ride_locations (see
 * rides_with_location + RLS), and this endpoint doesn't touch them.
 */
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id } = await params;
  if (!id) return NextResponse.json({ error: "missing id" }, { status: 400 });

  const supabase = await createClient();
  const { data: ride, error } = await supabase
    .from("rides")
    .select(
      "id, type, owner_id, from_city, from_state, to_city, to_state, from_street, to_street, ride_date, time_mode, ride_time, distance_meters, description",
    )
    .eq("id", id)
    .eq("status", "active")
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();

  if (error || !ride) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  // Owner identity is intentionally NOT attached: the sheet shows no
  // identity row, so nothing needs to leave the database for one.
  // The single exception is `is_mine`: the viewer may always know
  // whether a post is their own (they wrote it), and the sheet needs
  // it to hide the message-yourself dead end. A boolean leaks no
  // identity in either direction.
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { owner_id, ...rest } = ride;
  return NextResponse.json({
    ride: { ...rest, is_mine: !!user && owner_id === user.id },
  });
}
