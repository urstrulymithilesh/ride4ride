"use client";

import { useActionState, useState } from "react";
import { deleteAccount, type ProfileState } from "@/app/settings/actions";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField } from "@/components/ui/text-field";
import { FormStatus } from "@/components/ui/form-status";

const initialState: ProfileState = {};

/**
 * Danger zone: permanent account deletion. Two steps — arm, then type
 * DELETE — so it can't happen by accident. Success redirects home.
 */
export function DeleteAccountForm() {
  const [state, formAction] = useActionState(deleteAccount, initialState);
  const [armed, setArmed] = useState(false);

  if (!armed) {
    return (
      <button
        type="button"
        onClick={() => setArmed(true)}
        className="btn border border-danger/60 px-4 text-sm font-semibold text-danger hover:bg-danger/10"
      >
        Delete account
      </button>
    );
  }

  return (
    <form action={formAction} className="flex flex-col gap-3">
      <TextField
        label="Type DELETE to confirm"
        name="confirm"
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        placeholder="DELETE"
      />
      <FormStatus error={state.error} />
      <div className="flex gap-2">
        <SubmitButton pendingText="Deleting…" variant="danger" className="flex-1">
          Delete forever
        </SubmitButton>
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="btn btn-secondary flex-1 px-4 text-sm"
        >
          Keep my account
        </button>
      </div>
    </form>
  );
}
