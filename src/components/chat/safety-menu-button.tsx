"use client";

import { useState } from "react";

/**
 * Horizontal three-dots button (liquid glass) pinned to the right
 * of the thread title. Opens the safety panel (block/report/delete)
 * as a dropdown anchored under the button in the pinned header —
 * the message list does not move.
 */
export function SafetyMenuButton() {
  const [open, setOpen] = useState(false);

  function toggleSafety() {
    const panel = document.getElementById("safety-panel");
    if (!panel) return;
    const next = panel.hidden;
    panel.hidden = !next;
    setOpen(next);
  }

  return (
    <button
      type="button"
      onClick={toggleSafety}
      aria-expanded={open}
      aria-label="Safety options"
      title="Safety options"
      className="liquid-glass flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-white transition-all active:scale-95"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="5" cy="12" r="2.6" />
        <circle cx="12" cy="12" r="2.6" />
        <circle cx="19" cy="12" r="2.6" />
      </svg>
    </button>
  );
}
