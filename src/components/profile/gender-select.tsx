"use client";

import { useId, useState } from "react";
import { FieldError } from "@/components/ui/text-field";

/** Display label for a stored gender value — one wording site-wide. */
export function genderLabel(value: string): string {
  return value === "female" ? "Female" : value === "male" ? "Male" : "—";
}

/**
 * Shared Male/Female selector — the single source for gender input
 * site-wide (signup + settings). Selected pill follows the primary
 * button recipe (token `primary`, not raw white); unselected follows
 * `btn-secondary` (hairline border, white/10 hover). Both call sites
 * submit the hidden `gender` field, so the server contract is identical.
 */
export function GenderSelect({
  defaultValue = "",
  error,
  compact = false,
  hideLabel = false,
}: {
  defaultValue?: string;
  error?: string;
  /** Compact keeps mobile 44px height everywhere (no sm: upscale). */
  compact?: boolean;
  /** Mirrors TextField: signup hides labels, settings shows them. */
  hideLabel?: boolean;
}) {
  const [value, setValue] = useState(defaultValue);
  const labelId = useId();
  return (
    <div className="flex flex-col gap-1.5">
      <span
        id={labelId}
        className={`text-sm font-medium text-content ${hideLabel ? "sr-only" : ""}`}
      >
        Gender
      </span>
      <input type="hidden" name="gender" value={value} />
      <div className="flex gap-2" role="group" aria-labelledby={labelId}>
        {(["male", "female"] as const).map((g) => (
          <button
            key={g}
            type="button"
            onClick={() => setValue(g)}
            aria-pressed={value === g}
            className={`${compact ? "min-h-11" : "min-h-11 sm:min-h-12"} flex-1 rounded-xl border px-2 text-[13px] font-medium transition-colors sm:text-sm ${
              value === g
                ? "border-primary bg-primary text-black"
                : "border-hairline text-muted hover:bg-white/10 hover:text-content"
            }`}
          >
            {genderLabel(g)}
          </button>
        ))}
      </div>
      {error ? (
        <FieldError>{error}</FieldError>
      ) : hideLabel ? null : (
        <p className="text-xs text-muted">Picks your default avatar.</p>
      )}
    </div>
  );
}
