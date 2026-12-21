import type { PointerEvent } from "react";

/**
 * Liquid-glass touch tracking: records where the finger/pointer is
 * on the button as CSS variables, so the ::after highlight in
 * globals.css follows the touch point while pressed — the way
 * Apple's glass speculars respond to touch location.
 */
export function liquidPressMove(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const rect = el.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return;
  el.style.setProperty(
    "--lg-x",
    `${(((e.clientX - rect.left) / rect.width) * 100).toFixed(1)}%`,
  );
  el.style.setProperty(
    "--lg-y",
    `${(((e.clientY - rect.top) / rect.height) * 100).toFixed(1)}%`,
  );
}
