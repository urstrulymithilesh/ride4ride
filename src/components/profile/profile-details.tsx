"use client";

import { useActionState, useEffect, useState } from "react";
import {
  changePassword,
  updateProfile,
  type ProfileState,
} from "@/app/settings/actions";
import { TextField } from "@/components/ui/text-field";
import { SubmitButton } from "@/components/ui/submit-button";
import { IconButton } from "@/components/ui/icon-button";
import { GenderSelect } from "@/components/profile/gender-select";

const emptyState: ProfileState = {};

function PencilIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </svg>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-muted">{label}</dt>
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
    <section aria-label="Profile details" className="reveal card relative mt-4">
      <div className="absolute right-3 top-3">
        <IconButton
          label={editing ? "Cancel editing" : "Edit profile"}
          onClick={() => setEditing((v) => !v)}
          aria-expanded={editing}
        >
          <PencilIcon />
        </IconButton>
      </div>

      {!editing ? (
        <dl className="grid grid-cols-2 gap-3 pr-14 text-sm">
          <Detail label="Name" value={displayName} />
          <Detail label="Date of birth" value={dobDisplay} />
          <Detail label="Email" value={email || "—"} />
          <Detail label="Phone number" value={phone || "—"} />
          <Detail
            label="Gender"
            value={gender === "female" ? "Female" : gender === "male" ? "Male" : "—"}
          />
        </dl>
      ) : (
        <form
          key={formKey}
          action={formAction}
          className="flex flex-col gap-3 pr-14"
        >
          <TextField
            label="Name"
            name="displayName"
            defaultValue={displayName}
            error={fe?.displayName}
            required
          />
          <TextField
            label="Date of birth"
            name="dob"
            type="date"
            defaultValue={dob}
            error={fe?.dob}
            required
          />
          <GenderSelect compact defaultValue={gender} error={fe?.gender} />
          <TextField
            label="Email (optional)"
            name="email"
            type="email"
            defaultValue={email}
            error={fe?.email}
          />
          <TextField
            label="Phone number"
            name="phone"
            type="tel"
            autoComplete="tel"
            defaultValue={phone}
            error={fe?.phone}
          />
          {state.error ? (
            <p className="text-sm text-danger" role="alert">
              {state.error}
            </p>
          ) : null}
          {state.message ? (
            <p className="text-sm text-content" role="status">
              {state.message}
            </p>
          ) : null}
          <SubmitButton pendingText="Saving…">Save changes</SubmitButton>
        </form>
      )}
      {/* Success lives in view mode after the auto-close above; announcing
          it outside the editing branch keeps it visible. */}
      {!editing && state.message ? (
        <p className="mt-3 pr-14 text-sm text-content" role="status">
          {state.message}
        </p>
      ) : null}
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
        {state.error ? (
          <p className="text-sm text-danger" role="alert">
            {state.error}
          </p>
        ) : null}
        {state.message ? (
          <p className="text-sm text-content" role="status">
            {state.message}
          </p>
        ) : null}
        <SubmitButton pendingText="Saving…">Change password</SubmitButton>
      </form>
    </section>
  );
}
