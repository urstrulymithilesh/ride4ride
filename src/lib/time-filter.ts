/**
 * Client-side mirror of the feed's ?when= / ?time= server filter
 * (app/rides/page.tsx) so chips filter pins/cards instantly on tap
 * while the server round-trip confirms. Parsing rules are identical:
 * when is "asap", a real YYYY-MM-DD date, or empty (ignored); time is
 * HH:MM-HH:MM or a legacy bare HH:MM (start..24:00), only with a date.
 */

export interface TimeFilterRide {
  time_mode?: string | null;
  ride_date?: string | null;
  ride_time?: string | null;
}

export interface ParsedTimeFilter {
  when: string;
  /** Inclusive HH:MM bounds, or null for no time narrowing. */
  start: string | null;
  end: string | null;
}

export function parseTimeFilter(
  whenRaw: string | null,
  timeRaw: string | null,
): ParsedTimeFilter {
  const when =
    whenRaw === "asap"
      ? "asap"
      : whenRaw &&
          /^\d{4}-\d{2}-\d{2}$/.test(whenRaw) &&
          new Date(`${whenRaw}T00:00:00Z`).toISOString().slice(0, 10) ===
            whenRaw
        ? whenRaw
        : "";
  if (!when || when === "asap") return { when, start: null, end: null };
  const raw = (timeRaw ?? "").trim();
  const hm = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
  const hmEnd = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/;
  const range = raw.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (range && hm.test(range[1]) && hmEnd.test(range[2]) && range[1] <= range[2])
    return { when, start: range[1], end: range[2] === "24:00" ? "23:59" : range[2] };
  if (hm.test(raw)) return { when, start: raw, end: "23:59" };
  return { when, start: null, end: null };
}

export function matchesTimeFilter(
  ride: TimeFilterRide,
  filter: ParsedTimeFilter,
): boolean {
  if (!filter.when) return true;
  if (filter.when === "asap") return ride.time_mode === "asap";
  if (ride.ride_date !== filter.when) return false;
  if (!filter.start || !filter.end) return true;
  if (ride.time_mode === "anytime") return true;
  return (
    ride.time_mode === "at" &&
    ride.ride_time != null &&
    ride.ride_time >= filter.start &&
    ride.ride_time <= filter.end
  );
}
