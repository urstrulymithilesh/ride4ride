"use client";

import { useActionState } from "react";
import Link from "next/link";
import { signUp, type AuthState } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { FieldError, TextField } from "@/components/ui/text-field";
import { GenderSelect } from "@/components/profile/gender-select";
import { FormStatus } from "@/components/ui/form-status";
import { DobPicker } from "./dob-picker";

const initialState: AuthState = {};

/** One consent checkbox row (label + input + inline error). The two
 *  consents below stay separate instances — see the comment at the
 *  call site for why they must not be bundled. */
function ConsentCheckbox({
  id,
  error,
  children,
}: {
  id: string;
  error?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className="flex cursor-pointer items-start gap-2.5 text-sm text-content"
      >
        <input
          id={id}
          name={id}
          type="checkbox"
          required
          aria-describedby={error ? `${id}-error` : undefined}
          className="mt-0.5 size-4 shrink-0"
        />
        <span>{children}</span>
      </label>
      {error ? <FieldError id={`${id}-error`}>{error}</FieldError> : null}
    </div>
  );
}

export function SignUpForm({ redirectTo }: { redirectTo: string }) {
  const [state, formAction] = useActionState(signUp, initialState);

  if (state.message) {
    return (
      <div
        role="status"
        className="rounded-xl bg-success-soft p-4 text-sm text-content"
      >
        {state.message}{" "}
        <Link href="/login" className="font-medium text-success">
          Go to Log in
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="redirectTo" value={redirectTo} />
      <TextField
        label="Display name"
        name="displayName"
        autoComplete="name"
        autoCapitalize="words"
        autoCorrect="off"
        enterKeyHint="next"
        placeholder="Name"
        error={state.fieldErrors?.displayName}
        required
        hideLabel
      />
      <TextField
        label="Phone number"
        name="phone"
        type="tel"
        autoComplete="tel"
        inputMode="tel"
        enterKeyHint="next"
        autoCapitalize="none"
        placeholder="Phone number"
        error={state.fieldErrors?.phone}
        required
        hideLabel
      />
      <TextField
        label="Email (optional)"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        enterKeyHint="next"
        autoCapitalize="none"
        autoCorrect="off"
        placeholder="Email (Optional)"
        error={state.fieldErrors?.email}
        hideLabel
      />
      <TextField
        label="Password"
        name="password"
        type="password"
        autoComplete="new-password"
        enterKeyHint="next"
        placeholder="Password"
        error={state.fieldErrors?.password}
        required
        hideLabel
      />
      <DobPicker error={state.fieldErrors?.dob} />
      {/* Gender picks the default avatar. Required: every profile gets
          a face on day one. Shared with settings so the two stay identical. */}
      <GenderSelect hideLabel error={state.fieldErrors?.gender} />
      {/* Two SEPARATE consents, deliberately not combined. Bundling them
          would mean a user can only ever be shown to have agreed to the
          pair, never to either on its own. Both are recorded on the
          profile at account creation (migration 0009). The date of birth
          above is collected for the age shown on profiles; the checkbox
          below is the 18+ attestation. */}
      <div className="flex flex-col gap-3">
        <ConsentCheckbox id="ageConfirmed18" error={state.fieldErrors?.ageConfirmed18}>
          I confirm I am 18 years of age or older.
        </ConsentCheckbox>

        <ConsentCheckbox id="tosAccepted" error={state.fieldErrors?.tosAccepted}>
          I agree to the{" "}
          <Link href="/privacy-terms" className="font-medium text-primary underline">
            terms
          </Link>{" "}
          and{" "}
          <Link href="/privacy-terms" className="font-medium text-primary underline">
            privacy policy
          </Link>
          .
        </ConsentCheckbox>
      </div>

      <FormStatus error={state.error} />
      <SubmitButton pendingText="Creating account…">Create account</SubmitButton>
    </form>
  );
}
