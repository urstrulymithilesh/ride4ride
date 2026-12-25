"use client";

import { Suspense, useMemo, useState } from "react";
import { usePathname, useSearchParams } from "next/navigation";
import { OfferList } from "@/components/rides/offer-list";
import { TimeFilters } from "@/components/rides/time-filters";
import { EmptyState } from "@/components/ui/empty-state";
import type { RideCardData } from "@/components/rides/ride-card";

type Range = { start: number; end: number };
const DAY_END = 1440;

function hhmm(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function isFull(r: Range | null): boolean {
  return !r || (r.start === 0 && r.end === DAY_END);
}

/** City/state token match mirroring the server's endTokens rules
 *  (numeric ZIP tokens are skipped here — card data carries no ZIP;
 *  the server pool is place-unfiltered, this is the instant layer). */
function tokensMatch(
  city: string | null,
  state: string | null,
  text: string,
): boolean {
  const toks = text
    .split(",")
    .flatMap((p) => p.split(/\s+/))
    .map((t) => t.trim())
    .filter(Boolean);
  return toks.every((tok) => {
    if (/^\d+$/.test(tok)) return true;
    if (/^[A-Za-z]{2}$/.test(tok))
      return !!state && state.toLowerCase() === tok.toLowerCase();
    if (/^[A-Z]{3}$/.test(tok)) return true;
    return !!city && city.toLowerCase().includes(tok.toLowerCase());
  });
}

/**
 * Instant place match for one endpoint, mirroring the server's
 * resolvePlace semantics: airport fills match the tag (pickup) or
 * the airport's city/state (dropoff); university fills match the
 * post description or their city/state tail; anything else uses
 * city/state tokens.
 */
function matchesPlace(
  r: RideCardData,
  side: "from" | "to",
  raw: string,
): boolean {
  const t = raw.trim();
  if (!t) return true;
  const city = side === "from" ? r.from_city : r.to_city;
  const state = side === "from" ? r.from_state : r.to_state;
  const desc = (r.description ?? "").toLowerCase();

  if (t.includes("·")) {
    const [namePart, ...rest] = t.split("·");
    const name = namePart.trim().toLowerCase();
    if (name && desc.includes(name)) return true;
    return tokensMatch(city, state, rest.join("·"));
  }

  const airportFill = t.match(/^([A-Za-z]{3})\s+Airport(?:,|\s|$)/);
  if (airportFill) {
    if (side === "from") return r.from_airport === airportFill[1].toUpperCase();
    return tokensMatch(city, state, t.split(",").slice(1).join(","));
  }

  const legacyCode =
    t.match(/\(([A-Z]{3})\)\s*$/)?.[1] ??
    (/^[A-Z]{3}$/.test(t) ? t : null);
  if (legacyCode) return side === "from" ? r.from_airport === legacyCode : true;

  if (/university|college|institute/i.test(t))
    return desc.includes(t.toLowerCase());

  return tokensMatch(city, state, t);
}

/**
 * /rides board body: time filters + scrolling post list. Time
 * filtering happens HERE, over the already-loaded posts, so taps
 * and slider drags re-filter instantly with no server round-trip;
 * the URL is synced in place (history.replaceState) so copied links
 * still land filtered. Place searches are instant too: the search
 * bar updates the URL in place (instant mode) and this board
 * re-filters the loaded pool (the server's latest-300 pool) by the
 * live from/to params — matching the server's place semantics.
 */
function OfferBoardInner({
  rides,
  currentUserId,
  initialWhen,
  initialRange,
}: {
  rides: RideCardData[];
  currentUserId: string | null;
  initialWhen: string;
  initialRange: Range | null;
}) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const placeFrom = searchParams.get("from") ?? "";
  const placeTo = searchParams.get("to") ?? "";
  const [when, setWhen] = useState(initialWhen);
  const [range, setRange] = useState<Range | null>(
    isFull(initialRange) ? null : initialRange,
  );

  const syncUrl = (nextWhen: string, nextRange: Range | null) => {
    const qs = new URLSearchParams(window.location.search);
    if (nextWhen) qs.set("when", nextWhen);
    else qs.delete("when");
    if (nextRange) qs.set("time", `${hhmm(nextRange.start)}-${hhmm(nextRange.end)}`);
    else qs.delete("time");
    const s = qs.toString();
    window.history.replaceState(
      null,
      "",
      s ? `${pathname}?${s}` : pathname,
    );
  };

  const handleSelectDay = (next: string) => {
    setWhen(next);
    const nextRange = !next || next === "asap" ? null : range;
    if (!nextRange) setRange(null);
    syncUrl(next, nextRange);
  };

  const handleRangeChange = (next: Range | null) => {
    setRange(isFull(next) ? null : next);
  };

  const handleCommitRange = (next: Range | null) => {
    const normalized = isFull(next) ? null : next;
    setRange(normalized);
    syncUrl(when, normalized);
  };

  const filtered = useMemo(() => {
    const timeOk = (r: RideCardData): boolean => {
      if (when === "asap") return r.time_mode === "asap";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(when)) return true;
      if (r.ride_date !== when) return false;
      if (!range) return true;
      if (r.time_mode === "anytime") return true;
      if (r.time_mode !== "at" || !r.ride_time) return false;
      return (
        r.ride_time >= hhmm(range.start) && r.ride_time <= hhmm(range.end)
      );
    };
    return rides.filter(
      (r) =>
        matchesPlace(r, "from", placeFrom) &&
        matchesPlace(r, "to", placeTo) &&
        timeOk(r),
    );
  }, [rides, when, range, placeFrom, placeTo]);

  return (
    <>
      <TimeFilters
        value={when}
        timeValue={range ? `${hhmm(range.start)}-${hhmm(range.end)}` : ""}
        onSelectDay={handleSelectDay}
        onRangeChange={handleRangeChange}
        onCommitRange={handleCommitRange}
      />
      {/* Scroll region runs the full board height BEHIND the glass
          header, time filters and dock, so posts blur as they pass
          under them. Top padding = header height (12px top pad +
          72.5px search rows/divider + 8px bottom pad + 1px hairline
          + safe-area) + 12px gap + 36px filter chips + 12px gap, so
          the first post rests below the filters; bottom padding =
          dock height + 12px gap, so the last post rests above the
          dock at scroll end. */}
      <div className="scroll-region min-h-0 flex-1 px-4 pt-[calc(153.5px+env(safe-area-inset-top,0px))] pb-[calc(82px+env(safe-area-inset-bottom,0px))]">
        {filtered.length > 0 ? (
          <OfferList rides={filtered} currentUserId={currentUserId} />
        ) : (
          <div className="flex h-full flex-col justify-center">
            <EmptyState
              className="mt-0 border-0"
              title={
                rides.length === 0
                  ? "No rides available right now."
                  : "No rides match these filters."
              }
            />
          </div>
        )}
      </div>
    </>
  );
}

export function OfferBoard(props: Parameters<typeof OfferBoardInner>[0]) {
  return (
    <Suspense fallback={null}>
      <OfferBoardInner {...props} />
    </Suspense>
  );
}
