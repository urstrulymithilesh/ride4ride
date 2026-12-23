import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The phone number on a user's auth identity, for display in their
 * chat header. profiles.phone is only set when someone fills it in
 * manually on the account page; the sign-up phone lives on
 * auth.users and is the reliable source. Returns null when the user
 * has no phone identity or the lookup fails.
 */
export async function getAuthPhone(userId: string): Promise<string | null> {
  try {
    const admin = createAdminClient();
    const { data, error } = await admin.auth.admin.getUserById(userId);
    if (error || !data?.user?.phone) return null;
    return data.user.phone;
  } catch {
    return null;
  }
}
