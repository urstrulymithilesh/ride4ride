"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { PlaceAutocomplete } from "@/components/places/place-autocomplete";
import { SearchIcon } from "@/components/places/search-icons";

/** Fired with `true` while a search field owns focus (its dropdown may
 *  cover the map's count pill). Same contract the chips used; rides-map
 *  listens. */
export const CHIP_PANEL_EVENT = "r4r:chip-panel";

/** Fired when the recenter button is tapped. The map listens and drops
 *  any pin selection first, so the sheet closes and the hidden pins
 *  return before the camera flies home. */
export const RECENTER_EVENT = "r4r:recenter";

/**
 * Feed from→to search bar: two fields with a swap button between them.
 * Each field takes a city, university, or airport — picks commit the
 * full title ("Aurora, IL", "Chicago O'Hare (ORD)", "Lewis University")
 * as plain from/to text, and the page's resolvePlace routes airport
 * titles to the tagged-post match and university names to the
 * description match. No separate airport/university params are written:
 * interacting with the bar replaces any ?airport= / ?university= from
 * an old link instead of stacking an invisible filter under new text.
 */
export function SearchForm({
  type,
  fromDefault,
  toDefault,
}: {
  type: string;
  fromDefault: string;
  toDefault: string;
}) {
  const router = useRouter();
  const [from, setFrom] = useState(fromDefault);
  const [to, setTo] = useState(toDefault);
  // The pickup counts as chosen only via a dropdown pick (or a shared
  // link, which seeds fromDefault). Typed-but-uncommitted text does not
  // unlock drop off.
  const [pickedFrom, setPickedFrom] = useState<string | null>(
    fromDefault.trim() ? fromDefault : null,
  );
  const toLocked = !pickedFrom;

  const runSearch = (f: string, t: string) => {
    // The tab is the route: hail lives at /, cars at /rides.
    const path = type !== "get" ? "/rides" : "/";
    const qs = new URLSearchParams();
    if (f.trim()) qs.set("from", f.trim());
    if (t.trim()) qs.set("to", t.trim());
    const s = qs.toString();
    router.push(s ? `${path}?${s}` : path);
  };

  const commit = (side: "from" | "to", value: string) => {
    if (side === "from") setFrom(value);
    else setTo(value);
    (document.activeElement as HTMLElement | null)?.blur?.();
    runSearch(side === "from" ? value : from, side === "to" ? value : to);
  };

  // Dropdown picks commit. Only a pickup pick unlocks drop off.
  const pick = (side: "from" | "to", opt: { title: string }) => {
    if (side === "from") setPickedFrom(opt.title);
    commit(side, opt.title);
  };

  const change = (side: "from" | "to", v: string) => {
    if (side === "from") {
      setFrom(v);
      // Clearing pickup cascades: drop off loses its origin context, so
      // it clears too instead of filtering on its own. Editing pickup
      // away from the picked value merely locks drop off (no navigation
      // mid-typing).
      if (!v.trim()) {
        setPickedFrom(null);
        if (to.trim()) setTo("");
        runSearch("", "");
        return;
      }
      if (v !== pickedFrom) {
        setPickedFrom(null);
        if (to.trim()) setTo("");
      }
    } else {
      setTo(v);
    }
    // Clearing a field (X or select-all-delete) re-runs the search
    // without it. Mid-typing values never navigate — only picks,
    // submits, swaps, and clears do.
    if (!v.trim()) {
      runSearch(side === "from" ? "" : from, side === "to" ? "" : to);
    }
  };

  const swap = () => {
    if (!from.trim() && !to.trim()) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFrom(to);
    setTo(from);
    // A swap deliberately places both values, so the incoming pickup
    // counts as chosen and drop off stays usable.
    setPickedFrom(to.trim() ? to : null);
    runSearch(to, from);
  };

  const field = (
    side: "from" | "to",
    value: string,
    label: string,
  ) => {
    const locked = side === "to" && toLocked;
    return (
      // Each field is a full-width 32px row; the 30px input pins toward
      // the divider (bottom-aligned above, top-aligned below) so the
      // placeholder sits close to the divider — flex alignment, which
      // is deterministic in every browser. The magnifier sits
      // permanently at the row's left edge, before the text; once
      // there's a value the built-in clear X also appears at the
      // right. The locked dim covers icon + text alike.
      <div
        className={`relative flex h-8 min-w-0 ${
          side === "from" ? "items-end" : "items-start"
        } ${locked ? "opacity-40" : ""}`}
        onClick={(e) => {
          // Clicks on the row strip outside the (shorter) input still
          // focus it; clicks on the input/clear/dropdown pass through.
          if (e.target === e.currentTarget)
            e.currentTarget.querySelector("input")?.focus();
        }}
      >
        <PlaceAutocomplete
          value={value}
          onValueChange={(v) => change(side, v)}
          kind="all"
          placeholder="City, University or Airport"
          ariaLabel={`${label} search`}
          submitOnPick
          onSubmit={(opt) => pick(side, opt)}
          clearable
          disabled={locked}
          inputClassName="h-[30px] w-full bg-transparent pl-[28px] pr-10 text-[16px] leading-[20px] text-white outline-none placeholder:text-white/50 focus:outline-none disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute left-0 -translate-y-1/2 text-white/40 ${
              side === "from" ? "top-[17px]" : "top-[15px]"
            }`}
        >
          <SearchIcon size={16} />
        </span>
      </div>
    );
  };

  return (
    <form
      onSubmit={(e) => {
        // Enter with no highlighted suggestion commits the raw text.
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.blur?.();
        runSearch(from, to);
      }}
      onFocus={() =>
        window.dispatchEvent(
          new CustomEvent(CHIP_PANEL_EVENT, { detail: true }),
        )
      }
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          window.dispatchEvent(
            new CustomEvent(CHIP_PANEL_EVENT, { detail: false }),
          );
        }
      }}
    >
      {/* Stacked two-row bar: route dots on the left rail, hairline
          divider between the rows, magnifiers at each row's left edge,
          vertical swap at the far right. Rows are 32px; the rail's
          14px top/bottom padding centers each 6px dot on its
          row (same rail as RouteTimeline, shimmer included). Width
          caps at the 480 app column. */}
      <div
        data-dropdown-below
        className="flex w-[570px] max-w-full items-stretch rounded-[12px] border border-white/25 bg-black px-2"
      >
        <div
          aria-hidden="true"
          className="flex shrink-0 flex-col items-center pb-[14px] pt-[14px]"
        >
          <span className="r4r-route-dot size-1.5 rounded-full border border-white/50" />
          <span className="r4r-route-line w-px flex-1 bg-white/25" />
          <span className="r4r-route-dot r4r-route-dot-late size-1.5 rounded-full border border-white/50" />
        </div>
        <div className="ml-2 flex min-w-0 flex-1 flex-col">
          {field("from", from, "Pickup")}
          <div aria-hidden="true" className="h-[0.5px] bg-white/15" />
          {field("to", to, "Drop off")}
        </div>
        <button
          type="button"
          onClick={swap}
          disabled={!from.trim() && !to.trim()}
          aria-label="Swap pickup and drop off"
          className="flex w-9 shrink-0 items-center justify-center text-white/70 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M7 20V6" />
            <path d="m3 10 4-4 4 4" />
            <path d="M17 4v16" />
            <path d="m13 16 4 4 4-4" />
          </svg>
        </button>
      </div>
    </form>
  );
}
