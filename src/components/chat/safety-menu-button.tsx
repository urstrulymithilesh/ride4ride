"use client";

import { useState } from "react";

/**
 * Vertical three-dots button pinned to the right of the thread title.
 * Opens the safety panel (block/report/nickname/delete) that lives at
 * the top of the message scroll area, and scrolls it into view.
 */
export function SafetyMenuButton() {
  const [open, setOpen] = useState(false);

  function toggleSafety() {
    const panel = document.getElementById("safety-panel");
    if (!panel) return;
    const next = panel.hidden;
    panel.hidden = !next;
    setOpen(next);
    if (next) {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }

  return (
    <button
      type="button"
      onClick={toggleSafety}
      aria-expanded={open}
      aria-label="Safety options"
      title="Safety options"
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white transition-colors hover:bg-white/10"
    >
      <svg
        width="20"
        height="20"
        viewBox="0 0 24 24"
        fill="currentColor"
        aria-hidden="true"
      >
        <circle cx="12" cy="5" r="1.8" />
        <circle cx="12" cy="12" r="1.8" />
        <circle cx="12" cy="19" r="1.8" />
      </svg>
    </button>
  );
}
