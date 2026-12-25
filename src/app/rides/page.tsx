import Link from "next/link";
import type { Metadata } from "next";
import {
  canonicalUniversityName,
  searchPlaces,
  universityAbbreviation,
} from "@/lib/places";
import { createClient } from "@/lib/supabase/server";
import type { RideCardData } from "@/components/rides/ride-card";
import { SearchForm } from "@/components/places/search-form";
import { RidesMap } from "@/components/rides/rides-map";
import { OfferBoard } from "@/components/rides/offer-board";
import { EmptyState, EmptyStateLink } from "@/components/ui/empty-state";
import { buildMapRides } from "@/lib/ride-geo.server";
import { recordArrival } from "@/lib/arrivals";
import { getUser } from "@/lib/auth";

export const metadata: Metadata = { title: "Browse rides" };

// Named columns only — NEVER select *. The `rides` table has no address
// columns (those live in the row-protected `ride_locations` table), and
// listing them explicitly keeps that guarantee obvious and the query lean.
const CARD_COLUMNS =
  "id, type, owner_id, created_at, from_city, from_state, to_city, to_state, ride_date, time_mode, ride_time, distance_meters, from_street, to_street, from_airport, pin_lat, pin_lng, description";

// Same columns minus migration 0019's timing pair — the degraded fallback
// when those columns don't exist yet.
const BASE_CARD_COLUMNS =
  "id, type, owner_id, created_at, from_city, from_state, to_city, to_state, ride_date, distance_meters, from_street, to_street, description";

type RideType = "offer" | "get";

interface Params {
  from?: string;
  to?: string;
  airport?: string;
  university?: string;
  when?: string;
  time?: string;
}

/**
 * The feed, shared by both routes. The ROUTE picks the ride type, never
 * the URL: `/` is need-ride (hail), `/rides` is ride-available (car).
 * `?type=` links are legacy — the proxy strips them (see proxy.ts).
 */
export function BrowseRidesPage({
  searchParams,
  rideType,
}: {
  searchParams: Promise<Params>;
  rideType: RideType;
}) {
  return <FeedInner searchParams={searchParams} rideType={rideType} />;
}

/** `/rides` serves the ride-available feed. */
export default function RidesRoutePage({
  searchParams,
}: {
  searchParams: Promise<Params>;
}) {
  return <BrowseRidesPage searchParams={searchParams} rideType="offer" />;
}

async function FeedInner({
  searchParams,
  rideType,
}: {
  searchParams: Promise<Params>;
  rideType: RideType;
}) {
  const sp = await searchParams;

  // No current/future split anymore: each tab shows every ride of its
  // type, newest first. Timing lives on the pills, not in tabs.

  // Search is literal from→to text. Location scoping is no longer
  // inferred from IP: the map centers on the viewer's device and every
  // active ride is returned, nearest-first in the client.
  const resolvePlace = (raw: string): { text: string; university: boolean } => {
    const text = raw.trim();
    if (!text) return { text, university: false };
    // Airport fill ("ORD Airport, Chicago, IL"), legacy title
    // ("Chicago O'Hare (ORD)"), or bare code ("ORD"). Matched
    // structurally — a full-title round-trip through searchPlaces
    // need not return the title itself for this to scope correctly.
    const airportFill =
      text.match(/^([A-Za-z]{3})\s+Airport(?:,|\s|$)/)?.[1]?.toUpperCase();
    const code =
      text.match(/\(([A-Z]{3})\)\s*$/)?.[1] ??
      airportFill ??
      (/^[A-Z]{3}$/.test(text) ? text : null);
    if (code) {
      const known = searchPlaces(code, "airport", 5).some((r) =>
        r.title.includes(`(${code})`),
      );
      if (known) return { text: code, university: false };
    }
    // University fill ("UNT · Denton, TX"), title ("Lewis University ·
    // Romeoville, IL"), or bare name. Abbreviations resolve to the
    // canonical dataset name first.
    const name = text.split("·")[0]?.trim() || text;
    const canonicalUni = canonicalUniversityName(name);
    if (canonicalUni) return { text: canonicalUni, university: true };
    if (
      searchPlaces(name, "university", 5).some(
        (r) =>
          r.title.split("·")[0]?.trim().toLowerCase() === name.toLowerCase(),
      )
    ) {
      return { text: name, university: true };
    }
    // City text (or anything else): exact title hit keeps the canonical
    // value, otherwise the raw text tokenizes downstream.
    const hit = searchPlaces(text, "all", 5).find(
      (r) => r.title.toLowerCase() === text.toLowerCase(),
    );
    if (!hit) return { text, university: false };
    if (hit.kind === "university") {
      const uni = hit.title.split("·")[0]?.trim() || hit.title;
      return { text: uni, university: true };
    }
    // Airport titles read "Name (ORD)"; scope the bare IATA code so the
    // airport equality below matches tagged posts.
    if (hit.kind === "airport") {
      const c = hit.title.match(/\(([A-Z]{3})\)\s*$/)?.[1];
      return { text: c ?? hit.value, university: false };
    }
    return { text: hit.value, university: false };
  };
  const fromPlace = resolvePlace(sp.from ?? "");
  const toPlace = resolvePlace(sp.to?.trim() ?? "");
  const from = fromPlace.text;
  const to = toPlace.text;

  // Airport scope (?airport=ORD): strict IATA only, and only for codes
  // in our airports table — anything else is ignored, never queried.
  const airportCode = (sp.airport ?? "").trim().toUpperCase();
  const airportHit = /^[A-Z]{3}$/.test(airportCode)
    ? searchPlaces(airportCode, "airport", 5).find((r) =>
        r.title.includes(`(${airportCode})`),
      )
    : undefined;
  const airportValid = airportHit !== undefined;
  // Airport city for the drop-off side of the OR: there is no to_airport
  // column, so a dropoff "containing" the airport means the airport's own
  // city (ORD -> Chicago, IL).
  const airportCity = airportHit?.value
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const airportLabel = airportHit?.title ?? (airportValid ? airportCode : "");

  // University scope (?university=Lewis University): validated against
  // the vendored dataset — anything else is ignored, never queried. With
  // no university column, the description is the only literal signal, and
  // one ilike covers either end of the trip.
  const uniRaw = (sp.university ?? "").trim();
  const uniHit = uniRaw
    ? searchPlaces(uniRaw, "university", 5).find(
        (r) =>
          r.title.split("·")[0]?.trim().toLowerCase() ===
          uniRaw.toLowerCase(),
      )
    : undefined;
  const university = uniHit?.title.split("·")[0]?.trim() ?? "";

  // Time filter (?when=asap | YYYY-MM-DD) from the board's floating
  // chips: ASAP matches time_mode, a date matches ride_date exactly.
  // Anything else is ignored, never queried.
  const whenRaw = (sp.when ?? "").trim();
  const whenFilter =
    whenRaw === "asap"
      ? "asap"
      : /^\d{4}-\d{2}-\d{2}$/.test(whenRaw) &&
          new Date(`${whenRaw}T00:00:00Z`).toISOString().slice(0, 10) ===
            whenRaw
        ? whenRaw
        : "";
  // Time-of-day range slider (?time=HH:MM-HH:MM; a bare HH:MM is the
  // legacy single-thumb form, read as start..23:59): only meaningful
  // with a date selected; narrows that day to timed posts inside the
  // range (below). Canonicalized to the range form for the client.
  const timeRaw = (sp.time ?? "").trim();
  const timeRange = ((): { start: string; end: string } | null => {
    if (!whenFilter || whenFilter === "asap") return null;
    const hm = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
    const hmEnd = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;
    const range = timeRaw.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
    if (range && hm.test(range[1]) && hmEnd.test(range[2]) && range[1] <= range[2])
      return { start: range[1], end: range[2] };
    if (hm.test(timeRaw)) return { start: timeRaw, end: "24:00" };
    return null;
  })();
  const timeFilter = timeRange ? `${timeRange.start}-${timeRange.end}` : "";

  // Build an href preserving current params, dropping empties. Only
  // explicitly typed text travels in URLs. Stays on the current tab's
  // route (/ for hail, /rides for car).
  const hrefWith = (next: Partial<Params>) => {
    const base = rideType === "offer" ? "/rides" : "/";
    const merged = {
      from: sp.from?.trim() ?? "",
      to: sp.to?.trim() ?? "",
      airport: sp.airport?.trim() ?? "",
      university: sp.university?.trim() ?? "",
      ...next,
    };
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(merged)) {
      if (v) {
        qs.set(k, String(v));
      }
    }
    const s = qs.toString();
    return s ? `${base}?${s}` : base;
  };

  // Arrival tracking (T13) runs in parallel with the feed query below:
  // auth + the arrival insert overlap the query round-trip instead of
  // preceding it (the query doesn't need the viewer; only the arrival
  // row and the sheet's is_mine do, both resolved before return).
  const viewerPromise = getUser();
  const arrivalPromise = viewerPromise.then((v) =>
    recordArrival("feed", v?.id),
  );

  const supabase = await createClient();
  // Columns from migration 0019. Factored so the feed can retry without
  // them when the migration hasn't applied yet (degraded timing: ASAP).
  //
  // One scope per filter group. A single scope behaves exactly like a
  // plain from→to query; multiple scopes run in parallel and union by id,
  // which is how pick up AND drop off narrow to the route while airport
  // and university broaden to either end of the trip.
  // University searches match post descriptions. A canonical name
  // also matches its abbreviation ("University of North Texas" posts
  // that say "UNT"), so build the OR of both spellings — quoted
  // patterns, since canonical names can contain commas.
  const universityDescriptionOr = (name: string): string | null => {
    const abbr = universityAbbreviation(name);
    if (!abbr || abbr === name) return null;
    const esc = (s: string) => s.replace(/"/g, "");
    return `description.ilike."%${esc(name)}%",description.ilike."%${esc(abbr)}%"`;
  };

  const buildQuery = (
    columns: string,
    scope: "route" | "airport" | "uni",
    opts?: { noAirport?: boolean },
  ) => {
    let q = supabase
      .from("rides")
      .select(columns)
      .eq("status", "active")
      .gt("expires_at", new Date().toISOString())
      .eq("type", rideType);

    // /rides board: return the latest-posts pool unfiltered (no
    // place/time/token scopes); OfferBoard filters place+time on
    // the device for instant results.
    if (rideType === "offer")
      return q
        .order("created_at", { ascending: false })
        .limit(300)
        .returns<RideCardData[]>();

    // Time filter applies inside every scope (ANDed with its rules) —
    // except on /rides, where OfferBoard filters place+time on the
    // device over the pool returned above (see offer-board.tsx) —
    // unreachable here since offers returned early.
    if (whenFilter === "asap") q = q.eq("time_mode", "asap");
    else if (whenFilter) {
      q = q.eq("ride_date", whenFilter);
      // Slider range: timed posts inside it, plus flexible (anytime)
      // posts that day. ASAP posts are "now", not at a chosen time.
      if (timeRange)
        q = q.or(
          // 24:00 is the slider's inclusive midnight end; stored ride
          // times top out at 23:59, so clamp the SQL bound to that.
          `and(time_mode.eq.at,ride_time.gte.${timeRange.start},ride_time.lte.${timeRange.end === "24:00" ? "23:59" : timeRange.end}),time_mode.eq.anytime`,
        );
    }

    if (scope === "route") {
      const fromTokens = endTokens(from);
      const toTokens = endTokens(to);
      // University scope/search matches post text: with no university
      // column, the description is the only literal signal. Everything
      // else keeps the city/state/zip/airport token logic.
      if (fromPlace.university) {
        const o = universityDescriptionOr(from);
        q = o ? q.or(o) : q.ilike("description", `%${from}%`);
      }
      else
        for (const t of fromTokens) {
          if (/^\d+$/.test(t)) q = q.eq("from_zip", t);
          // Strict-uppercase 3 letters = a literal airport pick. Lowercase
          // 3-letter text falls through to the city match below.
          else if (/^[A-Z]{3}$/.test(t)) {
            if (!opts?.noAirport) q = q.eq("from_airport", t);
          } else if (/^[a-zA-Z]{2}$/.test(t)) q = q.ilike("from_state", t);
          else q = q.ilike("from_city", `%${t}%`);
        }
      if (toPlace.university) {
        const o = universityDescriptionOr(to);
        q = o ? q.or(o) : q.ilike("description", `%${to}%`);
      }
      else {
        // Destination airport (resolved to its IATA code above): there
        // is no to_airport column, so match the airport's own city in
        // the drop-off columns — the same rule the ?airport= scope uses.
        const toAirport = /^[A-Z]{3}$/.test(to)
          ? searchPlaces(to, "airport", 5).find((r) =>
              r.title.includes(`(${to})`),
            )
          : undefined;
        if (toAirport) {
          const [city, state] = toAirport.value
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean);
          if (city) q = q.ilike("to_city", `%${city}%`);
          if (state) q = q.eq("to_state", state);
        } else {
          for (const t of toTokens) {
            if (/^\d+$/.test(t)) q = q.eq("to_zip", t);
            else if (/^[a-zA-Z]{2}$/.test(t)) q = q.ilike("to_state", t);
            else q = q.ilike("to_city", `%${t}%`);
          }
        }
      }
    }

    if (scope === "airport" && airportValid && !opts?.noAirport) {
      // Pickup side is the tagged IATA code; drop-off side is the
      // airport's own city (there is no to_airport column). The degraded
      // retry drops this scope entirely (no from_airport column).
      const [city, state] = airportCity ?? [];
      q =
        city && state
          ? q.or(
              `from_airport.eq.${airportCode},and(to_city.ilike.%${city}%,to_state.ilike.${state}%)`,
            )
          : q.eq("from_airport", airportCode);
    }

    if (scope === "uni" && university) {
      const o = universityDescriptionOr(university);
      q = o ? q.or(o) : q.ilike("description", `%${university}%`);
    }

    return q
      .order("created_at", { ascending: false })
      .limit(120)
      .returns<RideCardData[]>();
  };

  // Chip combination: OR across scopes, AND inside the route scope. With
  // no chips set the route scope is unfiltered, preserving the old
  // show-everything board.
  const scopes: ("route" | "airport" | "uni")[] = [];
  if (from.trim() || to.trim()) scopes.push("route");
  if (airportValid) scopes.push("airport");
  if (university) scopes.push("uni");
  if (scopes.length === 0) scopes.push("route");

  const runScopes = async (
    columns: string,
    opts?: { noAirport?: boolean },
  ) => {
    // The degraded retry has no from_airport column, so the airport scope
    // (which needs it) is dropped there instead of erroring.
    const active = opts?.noAirport
      ? scopes.filter((s) => s !== "airport")
      : scopes;
    const runs =
      rideType === "offer"
        ? (["route"] as const)
        : active.length > 0
          ? active
          : (["route"] as const);
    const out = await Promise.all(
      runs.map((scope) => buildQuery(columns, scope, opts)),
    );
    const seen = new Set<string>();
    const data: RideCardData[] = [];
    let error: (typeof out)[number]["error"] = null;
    for (const r of out) {
      if (r.error && !error) error = r.error;
      for (const row of r.data ?? []) {
        if (!seen.has(row.id)) {
          seen.add(row.id);
          data.push(row);
        }
      }
    }
    data.sort((a, b) => +new Date(b.created_at) - +new Date(a.created_at));
    return {
      data: data.slice(0, rideType === "offer" ? 300 : 120),
      error,
    };
  };

  // Capture the error. Discarding it here is how a totally broken database
  // rendered as "0 current rides" with HTTP 200 and nothing in the logs:
  // `data` comes back null on failure, which is indistinguishable from an
  // empty result unless you look at `error`.
  let { data: rides, error: ridesError } = await runScopes(CARD_COLUMNS);

  // A missing timing, airport, or pin column is an expected state until
  // migrations 0019/0021/0022 are applied, so it warns instead of erroring.
  const pendingMigration = Boolean(
    ridesError && /time_mode|ride_time|from_airport|pin_lat|pin_lng/i.test(ridesError.message),
  );
  if (ridesError && !pendingMigration) {
    console.error("[rides] feed query failed:", ridesError.message, ridesError);
  }

  if (pendingMigration && ridesError) {
    console.warn(
      "[rides] timing/airport/pin columns missing — apply migrations 0019_ride_timing.sql, 0021_airports.sql, and 0022_pin_points.sql.",
    );
    const retry = await runScopes(BASE_CARD_COLUMNS, { noAirport: true });
    rides = (retry.data ?? []).map((r) => ({
      ...r,
      time_mode: "asap" as const,
      ride_time: null,
      from_airport: null,
      pin_lat: null,
      pin_lng: null,
    }));
    ridesError = retry.error;
    if (ridesError) {
      console.error(
        "[rides] fallback feed query failed:",
        ridesError.message,
        ridesError,
      );
    }
  }

  const viewer = await viewerPromise;
  await arrivalPromise;

  const list = rides ?? [];

  // Initial time range (minutes) for the board's instant client-side
  // filtering; derived from the validated ?time= range above.
  const initialRange = timeRange
    ? {
        start:
          Number(timeRange.start.split(":")[0]) * 60 +
          Number(timeRange.start.split(":")[1]),
        end:
          Number(timeRange.end.split(":")[0]) * 60 +
          Number(timeRange.end.split(":")[1]),
      }
    : null;

  // Ride-available board: no map. Sticky search on top, black page,
  // post cards in a list (tapping one opens the shared PinSheet).
  if (rideType === "offer") {
    // Fixed board (see .rides-board): glass header frozen on top,
    // posts scroll full-height behind it and behind the dock.
    return (
      <main className="rides-board inset-x-0 z-10 mx-auto flex w-full max-w-[480px] flex-col">
        <div
          data-feed-search
          data-rides-header-divider
          className="liquid-glass absolute inset-x-0 top-0 z-30 border-x-0 border-t-0 border-b border-hairline px-3 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))] [&::before]:hidden"
        >
          <SearchForm
            key={`${sp.from?.trim() ?? ""}|${to}|${airportCode}|${sp.university?.trim() ?? ""}`}
            type={rideType}
            fromDefault={sp.from?.trim() || airportLabel || university}
            toDefault={to}
            bottomDropdownAnchorSelector="[data-rides-header-divider]"
            bare
            instant
          />
        </div>

        {ridesError ? (
          <div className="scroll-region min-h-0 flex-1 px-4 pt-[calc(153.5px+env(safe-area-inset-top,0px))] pb-[calc(82px+env(safe-area-inset-bottom,0px))]">
            <div className="flex h-full flex-col justify-center">
              <EmptyState
                tone="danger"
                className="mt-0"
                title="Couldn't load rides."
                body="Something went wrong on our side, so we can't show the board right now. This is not the same as there being no rides."
                action={<EmptyStateLink href={hrefWith({})}>Try again</EmptyStateLink>}
              />
            </div>
          </div>
        ) : (
          <OfferBoard
            key={`${whenFilter}|${timeFilter}`}
            rides={list}
            currentUserId={viewer?.id ?? null}
            initialWhen={whenFilter}
            initialRange={initialRange}
          />
        )}
      </main>
    );
  }

  // Feed map pins and clusters. Exact pickup points never leave
  // ride_locations — the public pin is pre-jittered at post time.
  const mapRides = buildMapRides(list, viewer?.id);

  // Ride-type tabs live in the feed's bottom bar (see BottomNav's
  // FeedDock); the page itself renders no tab bar.

  return (
    <>
      {/* Full-bleed hail map: per-ride pins, close zoom (10-17).
          Ride-available (/rides) is the list board above, not a map. */}
      <RidesMap
        rides={mapRides}
        interactive
        minZoom={10}
        maxZoom={17}
        landingZoom={10}
        cluster={false}
      />

      <main className="pointer-events-none relative z-10 flex w-full flex-1 flex-col pb-4">
        {/* The ride-type switch is the feed's bottom bar (BottomNav);
            nothing floats between the search rows and it. */}

        {ridesError ? (
          /* ERROR state — deliberately NOT the empty state. An empty board and
             a broken board mean opposite things and must never look alike. */
          <div data-feed-error className="pointer-events-none fixed inset-x-0 bottom-[calc(9rem+env(safe-area-inset-bottom))] z-20 flex justify-center px-4">
            <div
              role="alert"
              className="glass pointer-events-auto w-full max-w-sm rounded-2xl border border-danger/60 p-6 text-center"
            >
              <p className="text-sm font-semibold text-content">
                Couldn&apos;t load rides.
              </p>
              <p className="mt-1 text-sm text-muted">
                Something went wrong on our side, so we can&apos;t show the
                board right now. This is not the same as there being no rides.
              </p>
              <Link
                href={hrefWith({})}
                className="mt-3 inline-block text-sm font-medium text-primary"
              >
                Try again
              </Link>
            </div>
          </div>
        ) : null}
      </main>
    </>
  );
}

/**
 * Split one search box into match tokens: a city name, a zip, a state
 * code, or a "city, st" pair — e.g. "aurora", "60505", "il",
 * "chicago, il". Callers AND the tokens together ("Lemont, IL" needs the
 * city AND the state — OR-ing them matches the whole state).
 */
function endTokens(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .flatMap((part) => part.split(/\s+/).map((t) => t.trim()))
    .filter(Boolean);
}
