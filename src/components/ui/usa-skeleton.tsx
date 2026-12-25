"use client";

import { useEffect, useState } from "react";

/**
 * USA silhouette for the home map's loading states, derived from the
 * SimpleMaps U.S. outline (free for commercial/personal use; all 51
 * state paths merged into one opaque silhouette in
 * public/usa-skeleton.svg). Rendered as a masked `.skeleton` — the
 * exact same fill, sweep band, and 1.6s linear loop as every other
 * skeleton block on the site, clipped to the map shape. The
 * reduced-motion block in globals.css freezes the sweep. Callers
 * size it identically — w-[min(84vw,400px)] — at every loading stage
 * (map overlay, location gate) so it stays put and never jumps
 * between stages.
 *
 * Client component (unlike the hook-free skeleton.tsx composites,
 * which server loading files import): phase-locks every instance to
 * the page-load timeline so a gate → overlay handoff never visibly
 * restarts the sweep.
 */
export function UsaMapSkeleton({ className = "" }: { className?: string }) {
  const mask = {
    WebkitMaskImage: 'url("/usa-skeleton.svg")',
    maskImage: 'url("/usa-skeleton.svg")',
    WebkitMaskSize: "100% 100%",
    maskSize: "100% 100%",
    WebkitMaskRepeat: "no-repeat",
    maskRepeat: "no-repeat",
    WebkitMaskPosition: "center",
    maskPosition: "center",
  } as const;
  const [delay, setDelay] = useState(0);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => {
      if (live) setDelay(-(performance.now() % 1600));
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <div
      aria-hidden="true"
      style={{ ...mask, animationDelay: `${delay}ms` }}
      className={`skeleton aspect-[1000/589] max-w-full ${className}`}
    />
  );
}
