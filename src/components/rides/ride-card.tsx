import { FitHeadline } from "@/components/rides/fit-headline";
import { parseRouteLabelPrefix } from "@/lib/route-label";
import { RouteTimeline } from "@/components/rides/route-timeline";
import { abbreviateStreet, formatClockUpper, formatMiles, formatPlace, formatPostedAt } from "@/lib/utils/format";

/**
 * The subset of `rides` shown on a public card. Deliberately NO address /
 * coordinate fields — those live in the row-protected `ride_locations` table
 * and are never part of a public query, with one deliberate exception:
 * `pin_lat` / `pin_lng`, a pre-jittered near-pickup pin computed at post
 * time, never the exact point. `displayName` is attached by the page
 * and is null for signed-out viewers (poster identity is full-details
 * material, same rule as the detail page).
 */
export interface RideCardData {
  id: string;
  type: "offer" | "get";
  owner_id: string;
  created_at: string;
  from_city: string;
  from_state: string;
  to_city: string;
  to_state: string;
  ride_date: string | null;
  time_mode: "asap" | "anytime" | "at";
  ride_time: string | null;
  distance_meters: number | null;
  from_street: string | null; // masked, no number; 'get' only
  to_street: string | null; // masked, no number; 'get' only
  from_airport: string | null; // public IATA tag for airport scoping
  pin_lat: number | null; // public near-pickup pin, never exact; 'get' only
  pin_lng: number | null; // public near-pickup pin, never exact; 'get' only
  description: string | null;
  displayName: string | null;
}

/**
 * Public endpoint labels for a ride card, in priority order:
 * the route-label prefix stored on quick-posts (the exact place the
 * poster picked — "UNT · Denton, TX", "ORD Airport, Chicago, IL"),
 * then an airport tag ("ORD Airport, Chicago, IL"), then the masked
 * street tier for rider posts ("Main St • Riverside, CA"), then
 * city/state. Shared by card surfaces so every post reads the same.
 */
export function rideEndpointLabels(
  ride: Pick<
    RideCardData,
    | "type"
    | "from_city"
    | "from_state"
    | "from_street"
    | "from_airport"
    | "to_city"
    | "to_state"
    | "to_street"
    | "description"
  >,
) {
  const parsed = parseRouteLabelPrefix(ride.description);
  const fromLabel =
    parsed?.from ??
    (ride.from_airport
      ? `${ride.from_airport} Airport, ${formatPlace(ride.from_city, ride.from_state)}`
      : ride.type === "get" && ride.from_street
        ? `${abbreviateStreet(ride.from_street)} • ${formatPlace(ride.from_city, ride.from_state)}`
        : formatPlace(ride.from_city, ride.from_state));
  const toLabel =
    parsed?.to ??
    (ride.type === "get" && ride.to_street
      ? `${abbreviateStreet(ride.to_street)} • ${formatPlace(ride.to_city, ride.to_state)}`
      : formatPlace(ride.to_city, ride.to_state));
  return { fromLabel, toLabel };
}

export function RideCard({
  ride,
  signedIn,
}: {
  ride: RideCardData;
  signedIn: boolean;
}) {
  const miles = formatMiles(ride.distance_meters);
  const { fromLabel, toLabel } = rideEndpointLabels(ride);
  const base =
    ride.type === "offer"
      ? "Ride available"
      : "Need ride";
  const headline = `${base}${miles ? ` for ${miles}` : ""}`;
  // Timing folds into the headline: ", @1:45 PM" for a set time,
  // "- AS SOON AS POSSIBLE" for asap, "- anytime" for flexible.
  const timingSuffix =
    ride.time_mode === "at" && ride.ride_time
      ? `, @${formatClockUpper(ride.ride_time)}`
      : ride.time_mode === "anytime"
        ? " - Anytime"
        : " - AS SOON AS POSSIBLE";
  const noteText =
    parseRouteLabelPrefix(ride.description)?.note ??
    ride.description?.trim() ??
    "";

  return (
    <article className="card px-4 pb-3 pt-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold leading-[20px] text-content">
            {ride.displayName ? ride.displayName : "New post"}
          </p>
          <p className="mt-0.5 text-[11px] leading-[14px] text-muted">
            {formatPostedAt(ride.created_at)}
          </p>
        </div>
      </div>
      {/* Always a single sentence: shrinks to fit, ellipsis only if it
          still overflows at the minimum size. */}
      <FitHeadline
        text={`${headline}${timingSuffix}`}
        highlight={ride.time_mode === "asap" ? "AS SOON AS POSSIBLE" : undefined}
      />
      <div className="mt-1.5 text-[13px] text-content/80">
        <RouteTimeline from={fromLabel} to={toLabel} />
      </div>
      {/* Note box: free text (route-label prefix stripped — it already
          shows as the endpoint labels above), so same gate as names —
          signed-in only. Signed-out viewers get no box rather than a
          wrong one. */}
      {signedIn && noteText ? (
        <p
          title={noteText}
          className="mt-2 line-clamp-2 rounded-xl border border-hairline px-3 py-2 text-[13px]"
        >
          <span className="font-semibold text-muted">Note: </span>
          <span className="text-content">{noteText}</span>
        </p>
      ) : null}
    </article>
  );
}
