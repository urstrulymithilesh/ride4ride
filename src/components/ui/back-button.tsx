"use client";

import { useRouter } from "next/navigation";
import { liquidPressMove } from "@/lib/liquid-press";

/** Back arrow: history back, falling back to the feed when there is no
 *  history to go back to (fresh tab, shared link). `circled` wraps it
 *  in a hairline ring (chat thread header). */
export function BackButton({
  fallback = "/",
  circled = false,
}: {
  fallback?: string;
  circled?: boolean;
}) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        if (typeof window !== "undefined" && window.history.length > 1) {
          router.back();
        } else {
          router.push(fallback);
        }
      }}
      aria-label="Back"
      onPointerMove={liquidPressMove}
      className={`flex h-11 w-11 items-center justify-center text-content ${
        circled ? "liquid-glass rounded-full" : ""
      }`}
    >
      <svg
        width={circled ? "24" : "32"}
        height={circled ? "18" : "24"}
        viewBox="0 0 32 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={circled ? "2.5" : "2"}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M29 12H4" />
        <path d="M11 5L4 12L11 19" />
      </svg>
    </button>
  );
}
