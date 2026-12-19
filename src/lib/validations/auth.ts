/**
 * Lightweight, dependency-free validation for auth forms.
 * (Swap for zod later if schemas grow — kept minimal for Phase 1.)
 */

export type FieldErrors = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalize a phone number to E.164 for Supabase Auth (which only
 * accepts E.164 for phone sign-up/sign-in).
 *
 * US-first: 10 digits (or 11 starting with 1) become +1...; anything
 * with an explicit leading + passes through after stripping formatting.
 * Returns null when the input cannot be a phone number.
 */
export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/[a-zA-Z]/.test(trimmed)) return null;
  const hasPlus = trimmed.startsWith("+");
  const digits = trimmed.replace(/\D/g, "");
  if (hasPlus) {
    if (digits.length < 7 || digits.length > 15) return null;
    return `+${digits}`;
  }
  let national = digits;
  // Tolerate a leading US country code or trunk prefix.
  if (national.length === 11 && national.startsWith("1")) {
    national = national.slice(1);
  }
  if (national.length !== 10) return null;
  return `+1${national}`;
}

/**
 * Current version of the Terms. Bump this whenever the Terms change in a
 * way that should require re-acceptance; `profiles.tos_version` records
 * what each user actually agreed to, so `profiles_missing_tos()` can find
 * everyone still on an older one.
 */
export const TOS_VERSION = "2026-09-03";

export type Gender = "male" | "female";

export interface SignUpInput {
  phone: string;
  /** Null when skipped at sign-up (can be added later in settings). */
  email: string | null;
  password: string;
  displayName: string;
  gender: Gender;
  /**
   * Deliberately two separate consents, not one combined checkbox.
   * Bundling "I am 18+" with "I accept the Terms" makes each weaker: a
   * user can only be shown to have agreed to the pair, never to either
   * on its own. Unbundled consent is the more defensible pattern for an
   * age attestation specifically, and this is one-way once real accounts
   * exist. `profiles` already stores them as separate columns.
   */
  ageConfirmed18: boolean;
  tosAccepted: boolean;
  /** YYYY-MM-DD. Required at signup so every profile has an age. */
  dob: string;
}

export interface SignInInput {
  /** E.164 phone. Phone + password is the only sign-in method for now. */
  phone: string;
  password: string;
}

/**
 * Whole years between a YYYY-MM-DD date and `now` — the one age
 * calculation behind both the 18+ gate (validateDateOfBirth) and the
 * age shown on profiles (formatAge), so a birthday-boundary change
 * can't make signup and the profile header disagree. Null when the
 * date is unusable or in the future.
 */
export function ageInYears(ymd: string, now: Date = new Date()): number | null {
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d) return null;
  let age = now.getFullYear() - y;
  const beforeBirthday =
    now.getMonth() + 1 < m ||
    (now.getMonth() + 1 === m && now.getDate() < d);
  if (beforeBirthday) age -= 1;
  return age >= 0 ? age : null;
}

/** YYYY-MM-DD date of birth. Required, real, past, and 18+. One rule
 *  shared by signup and settings so the age gate can't drift. */
export function validateDateOfBirth(dob: string): string | null {
  const value = dob.trim();
  if (!value) return "Enter your date of birth.";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "That date isn't valid.";
  const d = new Date(value + "T00:00:00");
  if (Number.isNaN(d.getTime())) return "That date isn't valid.";
  const now = new Date();
  if (d > now) return "Date of birth can't be in the future.";
  const age = ageInYears(value, now);
  if (age === null || age < 18) return "You must be 18 or older.";
  return null;
}

/** Password length rule shared by signup and settings change-password. */
export function validatePassword(password: string): string | null {
  if (password.length < 8)
    return "Password must be at least 8 characters.";
  return null;
}

/** Display-name rules shared by signup and settings so the limits (and
 *  their wording) can't drift between the two forms. */
export function validateDisplayName(displayName: string): string | null {
  if (displayName.length < 2)
    return "Display name must be at least 2 characters.";
  if (displayName.length > 50)
    return "Display name must be 50 characters or fewer.";
  return null;
}

/** Email rules shared by signup and settings. Empty is allowed
 *  (phone-only accounts; settings handles detachment separately). */
export function validateEmailAddress(email: string): string | null {
  if (!email) return null;
  if (!EMAIL_RE.test(email)) return "Enter a valid email address.";
  return null;
}

/** Gender pick shared by signup and settings (avatar signal). */
export function validateGender(gender: string): string | null {
  const value = gender.trim().toLowerCase();
  if (value !== "male" && value !== "female")
    return "Choose male or female.";
  return null;
}

export function validateSignUp(raw: {
  phone: string;
  email: string;
  password: string;
  displayName: string;
  gender: string;
  ageConfirmed18: boolean;
  tosAccepted: boolean;
  /** YYYY-MM-DD from the signup form. Stored on the profile at creation. */
  dob: string;
}): { ok: true; data: SignUpInput } | { ok: false; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  const phone = normalizePhone(raw.phone);
  if (!phone) fieldErrors.phone = "Enter a valid phone number.";
  // Email is skippable: empty means "later in settings". When given it
  // must be valid; the domain allowlist is enforced server-side.
  const emailRaw = raw.email.trim().toLowerCase();
  const email = emailRaw ? emailRaw : null;
  const emailError = validateEmailAddress(emailRaw);
  if (emailError) fieldErrors.email = emailError;
  const displayName = raw.displayName.trim();
  const displayNameError = validateDisplayName(displayName);
  if (displayNameError) fieldErrors.displayName = displayNameError;
  const password = raw.password;
  const gender = raw.gender.trim().toLowerCase();
  const genderError = validateGender(gender);
  if (genderError) fieldErrors.gender = genderError;
  const dobError = validateDateOfBirth(raw.dob);
  if (dobError) fieldErrors.dob = dobError;
  const passwordError = validatePassword(password);
  if (passwordError) fieldErrors.password = passwordError;
  // Both blocking, not advisory, and checked separately so the user is
  // told which one they missed. Neither can be applied retroactively to a
  // ride that has already happened.
  if (!raw.ageConfirmed18)
    fieldErrors.ageConfirmed18 = "You must confirm you are 18 or older.";
  if (!raw.tosAccepted)
    fieldErrors.tosAccepted =
      "You must accept the terms and privacy policy to create an account.";

  if (Object.keys(fieldErrors).length > 0) return { ok: false, fieldErrors };
  return {
    ok: true,
    data: {
      phone: phone as string,
      email,
      password,
      displayName,
      gender: gender as Gender,
      dob: raw.dob.trim(),
      ageConfirmed18: true,
      tosAccepted: true,
    },
  };
}

export function validateSignIn(raw: {
  identifier: string;
  password: string;
}): { ok: true; data: SignInInput } | { ok: false; fieldErrors: FieldErrors } {
  const fieldErrors: FieldErrors = {};
  const identifier = raw.identifier.trim();

  // Phone + password only, for now. No usernames anywhere.
  const phone = normalizePhone(identifier);
  if (!phone) {
    fieldErrors.identifier = identifier.includes("@")
      ? "Sign in with your phone number, not your email."
      : "Enter the phone number you signed up with.";
  }
  if (!raw.password) fieldErrors.password = "Enter your password.";

  if (Object.keys(fieldErrors).length > 0 || !phone)
    return { ok: false, fieldErrors };
  return { ok: true, data: { phone, password: raw.password } };
}

/**
 * HOOK for a later phase: .edu student verification.
 * Right now sign-up accepts any email and profiles default to 'unverified'.
 * When we add verification, gate/flag accounts using this helper.
 */
export function isEduEmail(email: string): boolean {
  return /\.edu$/i.test(email.trim().toLowerCase());
}

/**
 * Only allow internal, single-slash paths as post-auth redirect targets.
 * Prevents open-redirect via `?redirectTo=//evil.com`.
 */
export function sanitizeRedirect(
  path: string | null | undefined,
  fallback = "/",
): string {
  if (!path) return fallback;
  if (!path.startsWith("/") || path.startsWith("//")) return fallback;
  return path;
}
