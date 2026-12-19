"use client";

import { useEffect } from "react";

/**
 * Keeps every route rail shimmering in sync site-wide. CSS animations
 * start at mount, so rails mounted at different times (feed cards,
 * pin sheet, search bar, post form) would drift out of phase — and a
 * negative-delay offset can't fix rails inserted before hydration,
 * because their true start time is unknown. Instead each rail's
 * animation `startTime` is set to a shared epoch (the latest whole
 * multiple of the 2s cycle on the document timeline), which phases
 * every animation identically regardless of when it mounted. The
 * late dot's CSS delay (-0.8s travel offset) still applies on top.
 * A MutationObserver re-aligns rails mounted or re-inserted later;
 * re-applying the same epoch is idempotent, so no per-element guard
 * is needed (and a re-inserted node's restarted animation gets
 * caught by the next batch).
 */
const CYCLE_MS = 2000;
const SELECTOR = ".r4r-route-line, .r4r-route-dot";

export function RouteRailSync() {
  useEffect(() => {
    const syncAll = () => {
      // The document timeline runs on the performance.now() epoch.
      const now = performance.now();
      const epoch = Math.floor(now / CYCLE_MS) * CYCLE_MS;
      document.querySelectorAll<HTMLElement>(SELECTOR).forEach((el) => {
        // Clear any legacy inline delay so the stylesheet's own
        // offsets (late dot -0.8s) are the only ones in play.
        el.style.removeProperty("animation-delay");
        el.getAnimations().forEach((anim) => {
          anim.startTime = epoch;
        });
      });
    };

    syncAll();

    // Re-sync on the next frame after DOM changes: a just-inserted
    // rail's animation may not exist at mutation time, and the frame
    // callback also coalesces bursts of mutations into one pass.
    let scheduled = false;
    const observer = new MutationObserver(() => {
      if (scheduled) return;
      scheduled = true;
      requestAnimationFrame(() => {
        scheduled = false;
        syncAll();
      });
    });
    observer.observe(document.body, { childList: true, subtree: true });

    return () => observer.disconnect();
  }, []);

  return null;
}
