"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import {
  TOS_VERSION,
  validateSignUp,
  validateSignIn,
  sanitizeRedirect,
  type FieldErrors,
} from "@/lib/validations/auth";
import { getVerificationMode, allowedDomainsHint } from "@/lib/verification";

export interface AuthState {
  error?: string;
  fieldErrors?: FieldErrors;
  /** Set when sign-up succeeds but email confirmation is required. */
  message?: string;
}

async function siteOrigin(): Promise<string> {
  // Prefer the configured canonical URL; fall back to the request origin.
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? "http";
  return `${proto}://${host}`;
}

/**
 * Shared auth-call wrapper: retries network-class failures, since Auth
 * flaps with empty/500 responses. Returns the final { data, error }.
 * Non-network errors (bad credentials, duplicate account) return
 * immediately — retrying those is pointless.
 */
async function withAuthRetry<R>(
  tag: string,
  call: () => Promise<R & { error: { message?: string; status?: unknown } | null }>,
): Promise<R & { error: { message?: string; status?: unknown } | null }> {
  for (let attempt = 0; ; attempt++) {
    const res = await call();
    if (!res.error) return res;
    const msg = res.error.message?.trim() ?? "";
    console.error(`[auth:${tag}] attempt ${attempt + 1} failed:`, msg || "(no message)");
    const retryable =
      !msg || msg === "{}" || /fetch failed|network|timeout|500|503/i.test(msg);
    if (!retryable || attempt >= 2) return res;
    await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
  }
  // Unreachable: the loop always returns. Satisfies the type checker.
  throw new Error("unreachable");
}

/** Triage code for otherwise-opaque Auth failures (rate-limit vs server vs network). */
function triageCode(error: { status?: unknown } | null): string | number {
  return error != null && typeof error.status === "number" ? error.status : "network";
}

export async function signUp(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const result = validateSignUp({
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    password: String(formData.get("password") ?? ""),
    displayName: String(formData.get("displayName") ?? ""),
    gender: String(formData.get("gender") ?? ""),
    dob: String(formData.get("dob") ?? ""),
    // An unchecked checkbox submits nothing at all, so absence is "no".
    ageConfirmed18: formData.get("ageConfirmed18") === "on",
    tosAccepted: formData.get("tosAccepted") === "on",
  });
  if (!result.ok) return { fieldErrors: result.fieldErrors };

  const redirectTo = sanitizeRedirect(String(formData.get("redirectTo") ?? ""));
  const { phone, email, password, displayName, gender, dob } = result.data;
  const supabase = await createClient();

  // Email is optional at sign-up, but when given it must be allow-listed.
  // In "restrict" mode, only allow-listed email domains may be attached.
  // The list lives in the DB (allowed_email_domains) so it can be
  // changed without a redeploy. Since 0013 that table is a SIGNUP
  // ALLOWLIST ONLY — it no longer grants any badge.
  if (email && getVerificationMode() === "restrict") {
    const { data: allowed } = await supabase.rpc("is_allowed_student_email", {
      p_email: email,
    });
    if (!allowed) {
      return {
        fieldErrors: {
          email: `Sign up with ${await allowedDomainsHint(supabase)}.`,
        },
      };
    }
  }

  const origin = await siteOrigin();

  const { data, error } = await withAuthRetry("signup", () =>
    supabase.auth.signUp({
      phone,
      ...(email ? { email } : {}),
      password,
      options: {
        // Carried into profiles by handle_new_user() in the same transaction
        // as account creation (migration 0009), so an account cannot exist
        // without its acceptance record.
        data: {
          display_name: displayName,
          gender,
          date_of_birth: dob,
          age_confirmed_18: true,
          tos_version: TOS_VERSION,
        },
        emailRedirectTo: `${origin}/auth/confirm?next=${encodeURIComponent(redirectTo)}`,
      },
    }),
  );

  if (error) {
    // A taken phone number (or email) must not say which one exists.
    if (/already registered|already exists|duplicate|taken|in use/i.test(error.message ?? "")) {
      return { error: "An account with those details already exists." };
    }
    // Flapping Auth (e.g. a 500 with an empty message) must never render
    // as raw "{}" — fall back to something a human can act on. The code
    // is temporary triage signal (rate-limit vs server vs network).
    const raw = error.message?.trim();
    return {
      error:
        raw && raw !== "{}"
          ? raw
          : `Couldn't create your account. Please try again. (code ${triageCode(error)})`,
    };
  }

  // If confirmation is disabled, a session exists immediately.
  if (data.session) {
    revalidatePath("/", "layout");
    redirect(redirectTo);
  }

  // Otherwise prompt the user to confirm (email link or SMS code,
  // depending on what they signed up with).
  return {
    message: email
      ? "Check your email to confirm your account, then sign in to continue."
      : "Check your texts for a confirmation code, then sign in to continue.",
  };
}

export async function signIn(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const result = validateSignIn({
    identifier: String(
      formData.get("identifier") ?? formData.get("phone") ?? "",
    ),
    password: String(formData.get("password") ?? ""),
  });
  if (!result.ok) return { fieldErrors: result.fieldErrors };

  const redirectTo = sanitizeRedirect(String(formData.get("redirectTo") ?? ""));
  const supabase = await createClient();

  // Sign-in is phone + password only. Every failure collapses to the
  // same generic message to avoid leaking which part was wrong.
  const { error: signInError } = await withAuthRetry("signin", () =>
    supabase.auth.signInWithPassword({
      phone: result.data.phone,
      password: result.data.password,
    }),
  );
  if (signInError) {
    return { error: `Invalid phone number or password. (code ${triageCode(signInError)})` };
  }

  revalidatePath("/", "layout");
  redirect(redirectTo);
}

export async function signOut(): Promise<void> {
  const supabase = await createClient();
  await supabase.auth.signOut();
  revalidatePath("/", "layout");
  redirect("/");
}

/**
 * Start a password reset: email a recovery link that lands back in the
 * app, verifies, and drops the user in settings where the existing
 * password form sets the new one. Never reveals whether the address
 * has an account — the success message is identical either way.
 */
export async function requestPasswordReset(
  _prev: AuthState,
  formData: FormData,
): Promise<AuthState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { fieldErrors: { email: "Enter a valid email address." } };
  }

  const supabase = await createClient();
  const origin = await siteOrigin();
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${origin}/auth/confirm?next=${encodeURIComponent("/settings")}`,
  });
  if (error) {
    console.error("[reset-password] request failed:", error.message);
    return { error: "Couldn't send the link. Please try again." };
  }
  return {
    message: "If an account uses this email, a reset link is on its way.",
  };
}
