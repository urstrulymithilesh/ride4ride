import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Fallback for auto-reveal when the auto_reveal_conversation RPC is
 * unavailable (migration 0058 not applied yet): set both consent
 * flags on the conversation's ride_reveals row with the service-role
 * client. The caller (sendMessage) only invokes this after verifying
 * server-side that the ride owner sent the exact "Yes, I do."
 * prompt on a 'get' ride — that verification is the authorization;
 * this file never reads addresses or message content.
 *
 * Two steps because the insert guard trigger forces both flags to
 * false for a non-party writer; the follow-up update (which the
 * guard lets through for a non-party uid) sets them true.
 */
export async function autoRevealWithAdmin(input: {
  rideId: string;
  ownerId: string;
  viewerId: string;
}): Promise<boolean> {
  const admin = createAdminClient();

  const { data: existing, error: selErr } = await admin
    .from("ride_reveals")
    .select("id")
    .eq("ride_id", input.rideId)
    .eq("viewer_id", input.viewerId)
    .maybeSingle<{ id: string }>();
  if (selErr) {
    console.error("[autoRevealWithAdmin] lookup failed:", selErr.message, {
      rideId: input.rideId,
    });
    return false;
  }

  if (!existing) {
    const { error: insErr } = await admin.from("ride_reveals").insert({
      ride_id: input.rideId,
      viewer_id: input.viewerId,
      owner_id: input.ownerId,
    });
    if (insErr) {
      console.error("[autoRevealWithAdmin] insert failed:", insErr.message, {
        rideId: input.rideId,
      });
      return false;
    }
  }

  const { error: updErr } = await admin
    .from("ride_reveals")
    .update({ owner_agreed: true, viewer_agreed: true })
    .eq("ride_id", input.rideId)
    .eq("viewer_id", input.viewerId);
  if (updErr) {
    console.error("[autoRevealWithAdmin] update failed:", updErr.message, {
      rideId: input.rideId,
    });
    return false;
  }
  return true;
}
