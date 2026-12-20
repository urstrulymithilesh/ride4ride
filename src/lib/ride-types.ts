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
