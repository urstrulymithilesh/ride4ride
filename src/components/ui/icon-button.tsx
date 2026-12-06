"use client";

import type { ButtonHTMLAttributes, ReactNode } from "react";

/**
 * Single 44px icon button used site-wide (back, settings, attach, …).
 * Solid app fill + hairline border — no translucent `bg-app/70` one-offs,
 * no emoji labels. Pair with an inline SVG child.
 */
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
      className={`flex h-11 w-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-hairline bg-app text-content transition-colors hover:bg-white/10 ${className}`}
    >
      {children}
    </button>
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
