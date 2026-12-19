import "server-only";
import { createHash } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Rate limiting for signed-in actions, backed by Postgres
 * (see 0011_rate_limit.sql) because Vercel spreads invocations across
 * instances that share no memory — an in-process counter would reset
 * constantly and stop almost nothing.
 *
 * Only a SALTED hash of the user id is stored or sent to the database:
 * the raw id pairing would make the stored value directly identifying,
 * and the salt stops the hash from being reversible by enumeration.
 *
 * History: this module also carried an IP-based limiter for the
 * (long-removed) anonymous wanted-routes endpoint. That path had no
 * callers left, so it was deleted rather than kept as dead code; the
 * `wanted_routes` rows bucket in Postgres is likewise inert.
 */

/** Actions under rate limiting. Add a member, not a string literal. */
export type RateLimitBucket = "chat_send";

interface Limit {
  limit: number;
  windowSeconds: number;
}

const LIMITS: Record<RateLimitBucket, Limit> = {
  // Chat is bursty by nature (a fast exchange can hit 10/min). 60 per
  // 5 minutes is generous for real use and tight against a flood.
  chat_send: { limit: 60, windowSeconds: 5 * 60 },
};

/**
 * Consume one token for this bucket scoped to a signed-in user.
 * Returns true when the caller may proceed.
 *
 * FAILS OPEN. Chat must keep working through a DB hiccup — the cost of
 * blocking real conversation outweighs a brief spam window, and RLS +
 * block/ban policies still apply. Logs loudly so a broken limiter is
 * noticed instead of silently absent.
 */
export async function takeUserRateLimit(
  bucket: RateLimitBucket,
  userId: string,
): Promise<boolean> {
  const { limit, windowSeconds } = LIMITS[bucket];
  try {
    const salt = process.env.RATE_LIMIT_SALT ?? "ride4ride";
    const subject = createHash("sha256").update(`${salt}:user:${userId}`).digest("hex");
    const admin = createAdminClient();
    const { data, error } = await admin.rpc("rate_limit_take", {
      p_bucket: bucket,
      p_subject_hash: subject,
      p_limit: limit,
      p_window_seconds: windowSeconds,
    });
    if (error) {
      console.error(`[rate-limit] user check failed for ${bucket}:`, error.message, error);
      return true; // fail open for authenticated chat
    }
    return data === true;
  } catch (err) {
    console.error(`[rate-limit] user check threw for ${bucket}:`, err);
    return true; // fail open for authenticated chat
  }
}
