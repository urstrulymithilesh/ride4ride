import { addDays, todayInZone, timezoneForState } from "@/lib/pickup-tz";
import { formatClockUpper } from "@/lib/utils/format";

/** The ride fields the day/time line needs. */
export interface WhenRide {
  ride_date: string | null;
  time_mode: "asap" | "anytime" | "at";
  ride_time: string | null;
  from_state: string;
}

/** Header timing: "AS SOON AS POSSIBLE" stands alone (no day prefix); otherwise
 *  always "Day · Time": "Today · Anytime" / "Today · 10:00 PM" /
 *  "Tomorrow · Anytime" / "Nov 20 · 10:00 PM". Days are pickup-local,
 *  same rule as the map pills. */
export function whenLine(ride: WhenRide): string {
  if (ride.time_mode === "asap") return "AS SOON AS POSSIBLE";
  const tz = timezoneForState(ride.from_state);
  const today = todayInZone(tz);
  const time =
    ride.time_mode === "anytime"
      ? "Anytime"
      : ride.ride_time
        ? formatClockUpper(ride.ride_time)
        : "Anytime";
  const day =
    !ride.ride_date || ride.ride_date <= today
      ? "Today"
      : ride.ride_date === addDays(today, 1)
        ? "Tomorrow"
        : (() => {
            const [y, m, d] = (ride.ride_date as string)
              .split("-")
              .map(Number);
            return new Date(y, m - 1, d).toLocaleDateString("en-US", {
              month: "short",
              day: "numeric",
            });
          })();
  return `${day} · ${time}`;
}
