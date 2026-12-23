import {
  addDays,
  formatMonthDay,
  todayInZone,
  timezoneForState,
} from "@/lib/pickup-tz";
import { ageInYears } from "@/lib/validations/auth";

/** Format meters as US miles, e.g. 92000 -> "57 mi". */
export function formatDistance(meters: number | null | undefined): string | null {
  if (meters == null) return null;
  const miles = meters * 0.000621371;
  return `${miles < 10 ? miles.toFixed(1) : Math.round(miles)} mi`;
}

/** Same distance in words, e.g. 1931 -> "1.2 miles", 1609 -> "1 mile".
 *  Singular only for a displayed value of exactly 1 — 11/21/31 mi
 *  must stay plural (string suffix checks mislabel those as 1). */
export function formatMiles(meters: number | null | undefined): string | null {
  const short = formatDistance(meters);
  if (!short) return null;
  return parseFloat(short) === 1 ? "1 mile" : short.replace(" mi", " miles");
}

/** 'HH:MM' 24h -> 'h:mm am', e.g. "14:30" -> "2:30 pm". */
export function formatClock(hhmm: string): string {
  const m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h24 = Number(m[1]);
  const suffix = h24 < 12 ? "am" : "pm";
  return `${h24 % 12 || 12}:${m[2]} ${suffix}`;
}

/** 'HH:MM' 24h -> 'h.mm am', e.g. "13:45" -> "1.45 pm" (card headline). */
export function formatClockDots(hhmm: string): string {
  const m = /^([01][0-9]|2[0-3]):([0-5][0-9])$/.exec(hhmm.trim());
  if (!m) return hhmm;
  const h24 = Number(m[1]);
  const suffix = h24 < 12 ? "am" : "pm";
  return `${h24 % 12 || 12}.${m[2]} ${suffix}`;
}

/** Posted time, e.g. "Today • 10:05 am". Days compare in server time. */

/**
 * USPS street suffixes to their short forms. Applied to the trailing
 * word only ("Newberry Court" -> "Newberry Ct", "East New York Street"
 * -> "East New York St"), so name words like "Saint" are never touched.
 */
const STREET_SUFFIXES: Record<string, string> = {
  alley: "Aly",
  avenue: "Ave",
  boulevard: "Blvd",
  center: "Ctr",
  circle: "Cir",
  cove: "Cv",
  court: "Ct",
  crescent: "Cres",
  creek: "Crk",
  crossing: "Xing",
  drive: "Dr",
  expressway: "Expy",
  extension: "Ext",
  freeway: "Fwy",
  grove: "Grv",
  harbor: "Hbr",
  heights: "Hts",
  highway: "Hwy",
  island: "Is",
  junction: "Jct",
  lake: "Lk",
  landing: "Lndg",
  lane: "Ln",
  mountain: "Mtn",
  orchard: "Orch",
  parkway: "Pkwy",
  pine: "Pne",
  place: "Pl",
  plaza: "Plz",
  point: "Pt",
  port: "Prt",
  ridge: "Rdg",
  river: "Riv",
  road: "Rd",
  shore: "Shr",
  spring: "Spg",
  square: "Sq",
  street: "St",
  summit: "Smt",
  terrace: "Ter",
  trace: "Trce",
  trail: "Trl",
  turnpike: "Tpke",
  valley: "Vly",
  viaduct: "Viad",
  view: "Vw",
  village: "Vlg",
  vista: "Vis",
};

export function abbreviateStreet(street: string | null): string | null {
  if (!street) return street;
  const trimmed = street.trim();
  const m = /^(.*\s)?([A-Za-z]+)\.?$/.exec(trimmed);
  if (!m) return trimmed;
  const short = STREET_SUFFIXES[m[2].toLowerCase()];
  if (!short) return trimmed;
  return `${m[1] ?? ""}${short}`;
}
export function formatPostedAt(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const startOfDay = (x: Date) =>
    new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const dayDiff = Math.round(
    (startOfDay(now) - startOfDay(d)) / (24 * 60 * 60 * 1000),
  );
  const day =
    dayDiff <= 0
      ? "Today"
      : dayDiff === 1
        ? "Yesterday"
        : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  const h24 = d.getHours();
  const suffix = h24 < 12 ? "am" : "pm";
  const h = h24 % 12 || 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${day} • ${h}:${mm} ${suffix}`;
}

/** Ride detail timing line: "Today", "Tomorrow", or "Nov 20" from the
 *  ride date in the pickup's local day. Undated rides read as today. */
export function formatRideWhen(
  rideDate: string | null,
  fromState: string,
): string {
  const tz = timezoneForState(fromState);
  const today = todayInZone(tz);
  if (!rideDate || rideDate <= today) return "Today";
  if (rideDate === addDays(today, 1)) return "Tomorrow";
  return formatMonthDay(rideDate);
}

/** e.g. "Riverside, CA 92501" (zip optional). */
export function formatPlace(
  city: string,
  state: string,
  zip?: string | null,
): string {
  return `${city}, ${state}${zip ? ` ${zip}` : ""}`;
}

/**
 * Whole years between a YYYY-MM-DD date and now (for "Male, 24 years").
 * Null when there is no usable date.
 */
export function formatAge(ymd: string | null, now: Date = new Date()): number | null {
  if (!ymd) return null;
  return ageInYears(ymd, now);
}

/**
 * Stored phone (normalized "+1XXXXXXXXXX" or raw) -> "(333) 555-1234"
 * for display. Null when there is no usable number; unrecognized
 * shapes pass through trimmed so nothing is silently mangled.
 */
export function formatPhoneDisplay(phone: string | null): string | null {
  if (!phone) return null;
  const digits = phone.replace(/\D/g, "");
  const national =
    digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return phone.trim() || null;
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

/** "Mon YYYY" for "Joined Nov 2026". Empty string when unusable. */
export function formatJoined(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric" });
}

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

/**
 * YYYY-MM-DD -> "5 Jan 2002" for display — the same rendering the
 * DobPicker button shows, so view and edit mode agree. "—" when there
 * is no usable date.
 */
export function formatDob(ymd: string | null): string {
  if (!ymd) return "—";
  const [y, m, d] = ymd.split("-").map(Number);
  if (!y || !m || !d || m < 1 || m > 12) return "—";
  return `${d} ${MONTHS_SHORT[m - 1]} ${y}`;
}

/**
 * Compact relative activity ("now", "55m", "2h", "4d"). At 7+
 * days it returns null so callers fall back to an absolute date.
 */
export function formatActiveAgo(
  iso: string | null,
  now: number = Date.now(),
): string | null {
  if (!iso) return null;
  const ms = now - new Date(iso).getTime();
  if (Number.isNaN(ms) || ms < 0) return null;
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return "now";
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return null;
}
