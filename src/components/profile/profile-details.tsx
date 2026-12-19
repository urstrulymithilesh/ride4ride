"use client";

import { useActionState, useEffect, useState } from "react";
import {
  changePassword,
  updateProfile,
  type ProfileState,
} from "@/app/settings/actions";
import { TextField } from "@/components/ui/text-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { IconButton, PencilIcon } from "@/components/ui/icon-button";
import { GenderSelect, genderLabel } from "@/components/profile/gender-select";
import { DobPicker } from "@/app/(auth)/signup/dob-picker";
import { FormStatus } from "@/components/ui/form-status";

const emptyState: ProfileState = {};

function Detail({
  label,
  value,
  className = "",
}: {
  label: string;
  value: string;
  className?: string;
}) {
  return (
    <div className={`min-w-0 ${className}`}>
      <dt className="font-medium text-content">{label}</dt>
      <dd className="wrap-anywhere text-content">{value}</dd>
    </div>
  );
}

/**
 * Profile details with inline editing. View mode is a definition list;
 * the pencil (top-right) flips the same card into a form. No separate
 * edit section.
 */
export function ProfileDetails({
  displayName,
  dob,
  dobDisplay,
  email,
  phone,
  gender,
}: {
  displayName: string;
  dob: string;
  dobDisplay: string;
  email: string;
  phone: string;
  gender: string;
}) {
  const [editing, setEditing] = useState(false);
  const [state, formAction] = useActionState(updateProfile, emptyState);
  const fe = state.fieldErrors;

  // A successful save revalidates /settings, so fresh props arrive from
  // the server. Flip back to view mode so the user sees the saved values
  // instead of a stale open form.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- closing the editor on save-success is the intended sync, not a render cascade
    if (state.message) setEditing(false);
  }, [state.message]);

  // Uncontrolled inputs keep their DOM value after mount, so remount the
  // form whenever the server props change — otherwise an edit started
  // after a save would show pre-save text.
  const formKey = `${displayName}|${dob}|${email}|${phone}|${gender}`;

  return (
    <section aria-label="Profile details" className="reveal card mt-4">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-content">Profile details</h2>
        <IconButton
          label={editing ? "Cancel editing" : "Edit profile"}
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        >
          <PencilIcon />
        </IconButton>
      </div>

      {!editing ? (
        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
          <Detail label="Display name" value={displayName} className="col-span-2" />
          <Detail label="Date of birth" value={dobDisplay} />
          <Detail label="Email" value={email || "—"} />
          <Detail label="Phone number" value={phone || "—"} />
          <Detail label="Gender" value={genderLabel(gender)} />
        </dl>
      ) : (
        <form
          key={formKey}
          action={formAction}
          className="mt-3 flex flex-col gap-3"
        >
          <TextField
            label="Display name"
            name="displayName"
            autoComplete="name"
            autoCapitalize="words"
            autoCorrect="off"
            defaultValue={displayName}
            error={fe?.displayName}
            required
          />
          <DobPicker hideLabel={false} defaultValue={dob} error={fe?.dob} />
          <TextField
            label="Email (optional)"
            name="email"
            type="email"
            autoComplete="email"
            inputMode="email"
            autoCapitalize="none"
            autoCorrect="off"
            defaultValue={email}
            error={fe?.email}
          />
          <TextField
            label="Phone number"
            name="phone"
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            autoCapitalize="none"
            defaultValue={phone}
            error={fe?.phone}
          />
          <GenderSelect compact defaultValue={gender} error={fe?.gender} />
          <FormStatus error={state.error} message={state.message} />
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        </form>
      )}
      {/* Success lives in view mode after the auto-close above; announcing
          it outside the editing branch keeps it visible. */}
      {!editing ? <FormStatus message={state.message} className="mt-3" /> : null}
    </section>
  );
}

/** Password change, sitting right below the profile section. */
export function PasswordForm() {
  const [state, formAction] = useActionState(changePassword, emptyState);
  const fe = state.fieldErrors;

  return (
    <section aria-label="Change password" className="reveal card mt-3">
      <h2 className="text-sm font-semibold text-content">Change password</h2>
      {/* Remount on success so typed passwords clear out of the DOM. */}
      <form
        key={state.message ?? "password-form"}
        action={formAction}
        className="mt-3 flex flex-col gap-3"
      >
        <TextField
          label="New password"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          error={fe?.newPassword}
          required
        />
        <TextField
          label="Confirm new password"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          error={fe?.confirmPassword}
          required
        />
        <FormStatus error={state.error} message={state.message} />
        <SubmitButton pendingText="Saving…">Change password</SubmitButton>
      </form>
    </section>
  );
}
