"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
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

/** Fired by the hail map with detail=whether the blue dot is off its
 *  landing spot; the dock shows its recenter button only then. */
export const RECENTER_NEEDED_EVENT = "r4r:recenter-needed";

/** Fired by the hail map once its tiles are ready; on a cold load of
 *  `/` the dock waits for this before swapping its skeleton for the
 *  real pill/chips/+ (reveal). */
export const MAP_READY_EVENT = "r4r:map-ready";

/**
 * Feed from→to search bar: two fields with a swap button between them.
 * Each field takes a city, university, or airport — picks commit the
 * option's fill text ("Aurora, IL", "ORD Airport, Chicago, IL",
 * "UNT · Denton, TX") as plain from/to text, and the page's
 * resolvePlace routes airport fills to the tagged-post match and
 * university names to the description match. No separate
 * airport/university params are written:
 * interacting with the bar replaces any ?airport= / ?university= from
 * an old link instead of stacking an invisible filter under new text.
 */
export function SearchForm({
  type,
  fromDefault,
  toDefault,
  bottomDropdownAnchorSelector,
  bare = false,
  instant = false,
}: {
  type: string;
  fromDefault: string;
  toDefault: string;
  /** Bottom field's list opens 2px below the element this selects
   *  (the /rides header hairline under the bar). Hail passes none. */
  bottomDropdownAnchorSelector?: string;
  /** No black fill / rounded corners on the bar itself — the fields
   *  sit directly on the caller's surface (the /rides liquid-glass
   *  header). The hail map keeps its filled bar. */
  bare?: boolean;
  /** Instant mode (/rides board): searches update the URL in place
   *  (history.replaceState) and the board filters locally — no
   *  server round-trip per pick/clear. */
  instant?: boolean;
}) {
  const router = useRouter();

  // While a search field is in use the feed content hides (see the
  // r4r-searching rules in globals.css); never leak the body class
  // past this form's lifetime.
  useEffect(() => {
    return () => {
      document.body.classList.remove("r4r-searching");
    };
  }, []);

  const [from, setFrom] = useState(fromDefault);
  const [to, setTo] = useState(toDefault);
  // The two fields are independent: either can be searched on its own
  // (destination-only shows posts with that destination), and clearing
  // one never wipes the other.

  const runSearch = (f: string, t: string) => {
    // The tab is the route: hail lives at /, cars at /rides.
    const path = type !== "get" ? "/rides" : "/";
    const qs = new URLSearchParams();
    if (f.trim()) qs.set("from", f.trim());
    if (t.trim()) qs.set("to", t.trim());
    // Keep any active time filter across place searches.
    const cur = new URLSearchParams(window.location.search);
    for (const k of ["when", "time"]) {
      const v = cur.get(k);
      if (v) qs.set(k, v);
    }
    const s = qs.toString();
    const url = s ? `${path}?${s}` : path;
    if (instant) {
      // No navigation/fetch: the board re-filters from the URL
      // (useSearchParams) over its loaded pool, instantly.
      window.history.replaceState(null, "", url);
    } else {
      router.push(url);
    }
  };

  const commit = (side: "from" | "to", value: string) => {
    if (side === "from") setFrom(value);
    else setTo(value);
    (document.activeElement as HTMLElement | null)?.blur?.();
    runSearch(side === "from" ? value : from, side === "to" ? value : to);
  };

  // Dropdown picks commit immediately, either field on its own. The
  // committed text is the option's fill when present (airports:
  // "ORD Airport, Chicago, IL"), else its title — matching what the
  // autocomplete itself put in the field.
  const pick = (
    side: "from" | "to",
    opt: { title: string; fill?: string },
  ) => {
    commit(side, opt.fill ?? opt.title);
  };

  const change = (side: "from" | "to", v: string) => {
    if (side === "from") setFrom(v);
    else setTo(v);
    // Clearing a field (X or select-all-delete) re-runs the search
    // without it, keeping the other field's filter. Mid-typing values
    // never navigate — only picks, submits, swaps, and clears do.
    if (!v.trim()) {
      runSearch(side === "from" ? "" : from, side === "to" ? "" : to);
    }
  };

  const swap = () => {
    if (!from.trim() && !to.trim()) return;
    (document.activeElement as HTMLElement | null)?.blur?.();
    setFrom(to);
    setTo(from);
    runSearch(to, from);
  };

  const field = (
    side: "from" | "to",
    value: string,
    label: string,
  ) => {
    return (
      // Each field is a full-width 36px row with the input filling it,
      // so the placeholder text sits centered with equal padding
      // above and below it in both rows. The magnifier sits
      // permanently at the row's left edge, before the text; once
      // there's a value the built-in clear X also appears at the
      // right.
      <div className="relative min-w-0">
        <PlaceAutocomplete
          value={value}
          onValueChange={(v) => change(side, v)}
          kind="all"
          placeholder="City, University or Airport"
          ariaLabel={`${label} search`}
          submitOnPick
          onSubmit={(opt) => pick(side, opt)}
          clearable
          anchorToDivider={side === "from"}
          dropdownBottomAnchorSelector={
            side === "to" ? bottomDropdownAnchorSelector : undefined
          }
          inputClassName="h-9 w-full bg-transparent pl-[28px] pr-10 text-[16px] leading-[20px] text-white outline-none placeholder:text-center placeholder:text-white/35 focus:outline-none disabled:cursor-not-allowed"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute left-0 top-1/2 -translate-y-1/2 text-white/40"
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
      onFocus={() => {
        document.body.classList.add("r4r-searching");
        window.dispatchEvent(
          new CustomEvent(CHIP_PANEL_EVENT, { detail: true }),
        );
      }}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          document.body.classList.remove("r4r-searching");
          window.dispatchEvent(
            new CustomEvent(CHIP_PANEL_EVENT, { detail: false }),
          );
        }
      }}
    >
      {/* Stacked two-row bar: route dots on the left rail, hairline
          divider between the rows, magnifiers at each row's left edge,
          vertical swap at the far right. Rows are 36px; the rail's
          15px top/bottom padding centers each 6px dot on its
          row (same rail as RouteTimeline, shimmer included). Width
          caps at the 480 app column. */}
      <div
        className={`flex w-[570px] max-w-full items-stretch pl-0 ${bare ? "bg-transparent" : "rounded-[12px] bg-black"}`}
      >
        <div
          aria-hidden="true"
          className="flex shrink-0 flex-col items-center pb-[15px] pt-[15px]"
        >
          <span className="r4r-route-dot size-1.5 rounded-full border border-white/50" />
          <span className="r4r-route-line w-px flex-1 bg-white/25" />
          <span className="r4r-route-dot r4r-route-dot-late size-1.5 rounded-full border border-white/50" />
        </div>
        {/* The fields column carries data-dropdown-below so each
            field's list hangs off this column: same width and left
            edge as the hairline divider between the two searches. */}
        <div
          data-dropdown-below
          data-search-fields
          className="ml-2 flex min-w-0 flex-1 flex-col"
        >
          {field("from", from, "Pickup")}
          <div
            aria-hidden="true"
            data-search-divider
            className="h-[0.5px] bg-white/15"
          />
          {field("to", to, "Drop off")}
        </div>
        <button
          type="button"
          onClick={swap}
          disabled={!from.trim() && !to.trim()}
          aria-label="Swap pickup and drop off"
          className="flex w-9 shrink-0 items-center justify-end pr-1 text-white/70 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
        >
          <svg
            className="rotate-90"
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
            <polyline points="17 1 21 5 17 9" />
            <path d="M3 11V9a4 4 0 0 1 4-4h14" />
            <polyline points="7 23 3 19 7 15" />
            <path d="M21 13v2a4 4 0 0 1-4 4H3" />
          </svg>
        </button>
      </div>
    </form>
  );
}
