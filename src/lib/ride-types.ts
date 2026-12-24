import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Coarse ride-type lookup for rides the caller's session cannot see
 * (expired rides are owner-only under RLS). Selects only id+type —
 * public coarse fields, never address/coordinate columns — so this
 * stays clear of the address firewall a service-role read would
 * otherwise cross. Lives in its own file on purpose: the privacy
 * guard (scripts/check-privacy.mjs) forbids mixing the admin
 * client into files that query chat `messages`.
 */
export async function fetchRideTypes(
  rideIds: string[],
): Promise<Map<string, "offer" | "get">> {
  const out = new Map<string, "offer" | "get">();
  if (rideIds.length === 0) return out;
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("rides")
      .select("id, type")
      .in("id", rideIds)
      .returns<Array<{ id: string; type: "offer" | "get" }>>();
    for (const r of data ?? []) out.set(r.id, r.type);
  } catch {
    // Caller falls back to typeless handling.
  }
  return out;
}

/**
 * Single-ride variant for the chat thread header: when RLS hides an
 * expired ride from the non-owner, the thread still needs its type
 * (role icon, prompt gate), owner id, and coarse timing (so the
 * route pill subtitle stays correct instead of defaulting to
 * "Today • Anytime"). Also carries the STORED distance_meters (a
 * public-safe card field, computed once at creation) so an expired
 * ride's chat keeps showing it from the row instead of recomputing
 * via Directions on every load — the row survives expiry; only RLS
 * visibility changes. Same coarse-fields-only discipline as
 * fetchRideTypes above — timing/state/distance are public card
 * fields, never address/coordinate columns.
 */
export async function fetchRideTypeAndOwner(
  rideId: string,
): Promise<{
  type: "offer" | "get";
  ownerId: string;
  timeMode: "asap" | "anytime" | "at";
  rideTime: string | null;
  rideDate: string | null;
  fromState: string;
  /** Stored creation-time distance; survives expiry with the row. */
  distanceMeters: number | null;
} | null> {
  try {
    const admin = createAdminClient();
    const { data } = await admin
      .from("rides")
      .select("type, owner_id, time_mode, ride_time, ride_date, from_state, distance_meters")
      .eq("id", rideId)
      .maybeSingle<{
        type: "offer" | "get";
        owner_id: string;
        time_mode: "asap" | "anytime" | "at";
        ride_time: string | null;
        ride_date: string | null;
        from_state: string | null;
        distance_meters: number | null;
      }>();
    if (!data) return null;
    return {
      type: data.type,
      ownerId: data.owner_id,
      timeMode: data.time_mode ?? "anytime",
      rideTime: data.ride_time,
      rideDate: data.ride_date,
      fromState: data.from_state ?? "",
      distanceMeters: data.distance_meters,
    };
  } catch {
    return null;
  }
}
