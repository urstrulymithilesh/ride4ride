/**
 * Wire shape for a map pin. Coordinates are deliberately approximate
 * city-level points (never read from `ride_locations`), so this type is
 * safe to send to the browser.
 */
export interface MapRide {
  id: string;
  /** Near-pickup point (pre-jittered at post time, never the exact point). */
  lat: number;
  lng: number;
  /** Pill label: "2.0 miles • ASAP" (distance plus timing). */
  miles: string | null;
  /** Pickup city/state (public, coarse) — feeds the offer-tab clusters. */
  city: string;
  state: string;
  /** Sheet-ready public fields (the same masked columns the feed
   *  already sends), so the pin sheet renders instantly from payload
   *  data instead of fetching /api/rides/[id] after the tap. */
  sheet?: MapRideSheet;
}

/** Public ride fields the pin sheet renders (mirrors the API payload). */
export interface MapRideSheet {
  type: string;
  from_city: string;
  from_state: string;
  to_city: string;
  to_state: string;
  from_street: string | null;
  to_street: string | null;
  ride_date: string | null;
  time_mode: "asap" | "anytime" | "at";
  ride_time: string | null;
  distance_meters: number | null;
  description: string | null;
  is_mine: boolean;
}
