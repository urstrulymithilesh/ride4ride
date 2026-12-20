"use client";

import { useState } from "react";

/** The one field-label recipe (TextField, DobPicker, GenderSelect). */
export const fieldLabelClass = "text-sm font-medium text-content";

/** Inline field hint — muted small print under a field when there's
 *  no error (the error branch renders FieldError instead). */
export function FieldHint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted">{children}</p>;
}

/** Inline field error — the one small-red pattern under every field
 *  (TextField, DobPicker, GenderSelect, consent checkboxes). */
export function FieldError({
  id,
  className = "",
  children,
}: {
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <p id={id} className={`text-xs text-danger ${className}`} role="alert">
      {children}
    </p>
  );
}

function EyeIcon() {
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
      <path d="M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  );
}

function EyeOffIcon() {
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
      <path d="M9.88 9.88a3 3 0 1 0 4.24 4.24" />
      <path d="M10.73 5.08A10.4 10.4 0 0 1 12 5c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24" />
      <path d="M2 2l20 20" />
    </svg>
  );
}

/** A labelled text input with inline error, styled for auth forms. Password fields get a show/hide eye toggle. */
export function TextField({
  label,
  name,
  type = "text",
  autoComplete,
  defaultValue,
  placeholder,
  hint,
  error,
  required,
  hideLabel,
  inputMode,
  enterKeyHint,
  autoCapitalize,
  autoCorrect,
}: {
  label: string;
  name: string;
  type?: string;
  autoComplete?: string;
  defaultValue?: string;
  placeholder?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  hideLabel?: boolean;
  inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
  enterKeyHint?: "enter" | "done" | "go" | "next" | "previous" | "search" | "send";
  autoCapitalize?: string;
  autoCorrect?: string;
}) {
  const id = `field-${name}`;
  const [visible, setVisible] = useState(false);
  const isPassword = type === "password";
  const inputType = isPassword ? (visible ? "text" : "password") : type;

  return (
    <div className="flex flex-col gap-1.5">
      <label
        htmlFor={id}
        className={`${fieldLabelClass} ${hideLabel ? "sr-only" : ""}`}
      >
        {label}
      </label>
      {isPassword ? (
        <div className="relative">
          <input
            id={id}
            name={name}
            type={inputType}
            autoComplete={autoComplete}
            defaultValue={defaultValue}
            placeholder={placeholder}
            required={required}
            inputMode={inputMode}
            enterKeyHint={enterKeyHint}
            autoCapitalize={autoCapitalize}
            autoCorrect={autoCorrect}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? `${id}-error` : undefined}
            className="input wrap-anywhere pr-11"
          />
          <button
            type="button"
            onClick={() => setVisible((v) => !v)}
            aria-label={visible ? `Hide ${label}` : `Show ${label}`}
            aria-pressed={visible}
            tabIndex={-1}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted transition-colors hover:text-content"
          >
            {visible ? <EyeOffIcon /> : <EyeIcon />}
          </button>
        </div>
      ) : (
        <input
          id={id}
          name={name}
          type={type}
          autoComplete={autoComplete}
          defaultValue={defaultValue}
          placeholder={placeholder}
          required={required}
          inputMode={inputMode}
          enterKeyHint={enterKeyHint}
          autoCapitalize={autoCapitalize}
          autoCorrect={autoCorrect}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
          className="input wrap-anywhere"
        />
      )}
      {error ? (
        <FieldError id={`${id}-error`}>{error}</FieldError>
      ) : hint ? (
        <FieldHint>{hint}</FieldHint>
      ) : null}
    </div>
  );
}
