"use client";

import Link from "next/link";
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";

/**
 * Single 44px icon-button recipe used site-wide (back, settings, attach, …).
 * Solid app fill + hairline border — no translucent `bg-app/70` one-offs,
 * no emoji labels. Pair with an inline SVG child. `IconLink` is the same
 * recipe as an anchor, for icon actions that navigate. Its `liquid`
 * variant swaps the solid surface for the shared `.liquid-glass`
 * material (chat-chrome glass, circular) used by the settings gear.
 */
const iconButtonBase =
  "flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center text-content";
const iconButtonSurface =
  "rounded-xl border border-hairline bg-app transition-colors hover:bg-white/10";

export function IconButton({
  children,
  label,
  className = "",
  ...rest
}: {
  children: ReactNode;
  label: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...rest}
      className={`${iconButtonBase} ${iconButtonSurface} ${className}`}
    >
      {children}
    </button>
  );
}

export function IconLink({
  children,
  label,
  liquid = false,
  className = "",
  ...rest
}: {
  children: ReactNode;
  label: string;
  /** Shared liquid-glass material, circular — the settings gear. */
  liquid?: boolean;
} & ComponentProps<typeof Link>) {
  return (
    <Link
      aria-label={label}
      title={label}
      {...rest}
      className={`${
        liquid
          ? `${iconButtonBase} liquid-glass rounded-full transition-transform duration-150 active:scale-95`
          : `${iconButtonBase} ${iconButtonSurface}`
      } ${className}`}
    >
      {children}
    </Link>
  );
}

/** Close X — 24px drawer/header scale, stroke 2 (heavier than the
 *  20px/1.8 icon set because it closes chrome, not a field). */
export function CloseIcon({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 6l12 12" />
      <path d="M18 6L6 18" />
    </svg>
  );
}

/** Bell — reminder affordance (replaces the 🔔 emoji that used to be
 *  inline text). Same 1.8 stroke as the 20px icon set. */
export function BellIcon({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </svg>
  );
}

export function AttachIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M21.44 11.05l-9.19 9.19a6 6 0 01-8.49-8.49l9.19-9.19a4 4 0 015.66 5.66l-9.2 9.19a2 2 0 01-2.82-2.83l8.49-8.48" />
    </svg>
  );
}

/** Edit pencil — same 20px / 1.8-stroke language as AttachIcon. */
export function PencilIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M17 3a2.8 2.8 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </svg>
  );
}

/** Settings gear — same 20px / 1.8-stroke language as AttachIcon. */
export function SettingsGearIcon() {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
    </svg>
  );
}
