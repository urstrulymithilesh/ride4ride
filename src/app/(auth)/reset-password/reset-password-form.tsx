"use client";

import { useActionState } from "react";
import { requestPasswordReset, type AuthState } from "@/app/(auth)/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { FormStatus } from "@/components/ui/form-status";

const initialState: AuthState = {};

export function ResetPasswordForm({ redirectTo }: { redirectTo: string }) {
  const [state, formAction] = useActionState(requestPasswordReset, initialState);

  if (state.message) {
    return <FormStatus message={state.message} className="text-center" />;
  }

  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="redirectTo" value={redirectTo} />
      <TextField
        label="Email"
        name="email"
        type="email"
        autoComplete="email"
        inputMode="email"
        placeholder="Email"
        error={state.fieldErrors?.email}
        required
        hideLabel
      />
      <FormStatus error={state.error} />
      <SubmitButton pendingText="Sending…">Send reset link</SubmitButton>
    </form>
  );
}
