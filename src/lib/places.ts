import { readFileSync } from "node:fs";
import { join } from "node:path";

export type PlaceKind = "city" | "airport" | "university";

export interface PlaceResult {
  kind: PlaceKind;
  /** Primary line, e.g. "Naperville, IL" or "ORD". */
  title: string;
  /** Secondary line, e.g. country or airport name. */
  sub: string;
  /** Machine-usable pick value, e.g. "Naperville, IL" or "Chicago, IL". */
  value: string;
  /**
   * Text put in the field when picked. Airports set this to
   * "ORD Airport, Chicago, IL" — the dropdown keeps the long name
   * ("Chicago O'Hare International Airport (ORD)"), the field shows
   * the compact code-first form. Absent = title, as before.
   */
  fill?: string;
  lat: number;
  lon: number;
}

interface CityRow {
  name: string;
  ascii: string;
  lat: number;
  lon: number;
  country: string;
  region: string;
  pop: number;
}

interface AirportRow {
  iata: string;
  name: string;
  city: string;
  region: string;
  country: string;
  lat: number;
  lon: number;
}

interface UniversityRow {
  name: string;
  country: string;
  lat: number;
  lon: number;
  /** Authoritative city override (curated corrections). When absent,
      the nearest city is derived from coordinates — which misfires on
      border towns (Lewis University sits in Romeoville, IL but its
      Wikidata point resolves nearer Lockport). */
  city?: string;
  region?: string;
}

const cache = new Map<string, unknown[]>();

function loadFile(file: "airports.json" | "cities.json" | "universities.json"): string {
  // Static per-file paths (not join(cwd, dir, variable)) so bundlers trace
  // precisely the vendored dataset instead of the whole project.
  if (file === "airports.json")
    return join(process.cwd(), "data", "places", "airports.json");
  if (file === "cities.json")
    return join(process.cwd(), "data", "places", "cities.json");
  return join(process.cwd(), "data", "places", "universities.json");
}

function load<T>(file: "airports.json" | "cities.json" | "universities.json"): T[] {
  const hit = cache.get(file);
  if (hit) return hit as T[];
  const rows = JSON.parse(readFileSync(loadFile(file), "utf8")) as T[];
  cache.set(file, rows);
  return rows;
}

function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

/** Nearest vendored city to a point (simple equirectangular distance). */
function nearestCity(lat: number, lon: number): CityRow | null {
  const cos = Math.cos((lat * Math.PI) / 180) || 1;
  let best: CityRow | null = null;
  let bestD = Infinity;
  for (const r of load<CityRow>("cities.json")) {
    const dx = (r.lon - lon) * cos;
    const dy = r.lat - lat;
    const d = dx * dx + dy * dy;
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  return best;
}

/**
 * Short forms for well-known universities whose full names are long
 * ("University of North Texas" -> "UNT"). Keyed by exact dataset name.
 * The dropdown keeps the full title; only the picked fill text uses
 * the abbreviation ("UNT · Denton, TX"), the same way airports fill
 * as "ORD Airport, Chicago, IL". Names not listed keep their full
 * form ("Lewis University · Romeoville, IL").
 */
export const UNIVERSITY_ABBREVIATIONS: Record<string, string> = {
  "University of North Texas": "UNT",
  "Arizona State University": "ASU",
  "Northern Illinois University": "NIU",
  "Massachusetts Institute of Technology": "MIT",
  "University of California, Los Angeles": "UCLA",
  "University of California, Berkeley": "UC Berkeley",
  "University of California, San Diego": "UCSD",
  "University of California, Davis": "UC Davis",
  "University of California, Irvine": "UCI",
  "University of California, Santa Barbara": "UCSB",
  "University of California, Riverside": "UCR",
  "University of California, Santa Cruz": "UCSC",
  "University of California, Merced": "UC Merced",
  "University of Texas at Austin": "UT Austin",
  "University of Texas at Dallas": "UT Dallas",
  "Pennsylvania State University": "Penn State",
  "University of Pennsylvania": "UPenn",
  "University of Massachusetts Amherst": "UMass Amherst",
  "Florida International University": "FIU",
  "Florida Atlantic University": "FAU",
  "University of Florida": "UF",
  "Florida State University": "FSU",
  "University of Georgia": "UGA",
  "North Carolina State University": "NC State",
  "University of North Carolina at Chapel Hill": "UNC-Chapel Hill",
  "University of South Florida": "USF",
  "University of Central Florida": "UCF",
  "Louisiana State University": "LSU",
  "University of Illinois Chicago": "UIC",
  "University of Southern California": "USC",
  "New York University": "NYU",
  "University of Houston": "UH",
  "Grand Valley State University": "GVSU",
  "University of Colorado Boulder": "CU Boulder",
  "Colorado State University": "Colorado State",
  "Washington State University": "WSU",
  "California Polytechnic State University": "Cal Poly",
  "University of Kansas": "KU",
  "University of Kentucky": "UK",
  "West Virginia University": "WVU",
  "University of Connecticut": "UConn",
  "University of Virginia": "UVA",
  "Virginia Commonwealth University": "VCU",
  "James Madison University": "JMU",
  "George Mason University": "GMU",
  "California State University, Northridge": "CSUN",
  "California State University, Long Beach": "CSULB",
  "San Diego State University": "SDSU",
  "San Jose State University": "SJSU",
  "University of West Florida": "UWF",
  "California Institute of Technology": "Caltech",
  "University of Michigan": "UMich",
  "University of Minnesota": "UMN",
  "University of Maryland": "UMD",
  "University of Tennessee": "UTK",
  "University of Missouri": "Mizzou",
  "University of Illinois Urbana-Champaign": "UIUC",
  "University of Vermont": "UVM",
  "University of New Hampshire": "UNH",
  "University of Maine": "UMaine",
  "University of Massachusetts Lowell": "UMass Lowell",
  "University of Massachusetts Dartmouth": "UMass Dartmouth",
  "University of Massachusetts Boston": "UMass Boston",
};

/**
 * Initials abbreviations for the remaining long university names
 * ("University of West Florida" -> "UWF", "University of Alabama at
 * Birmingham" -> "UAB"). Built once from the dataset for names that
 * are long-form university/institute names with 3+ significant words,
 * skipping curated entries, mojibake rows, and any abbreviation that
 * collides (two names, or a curated value) — collided names keep
 * their full form rather than resolving to the wrong school.
 */
let generatedAbbreviationsCache: {
  byName: Map<string, { name: string; abbr: string }>;
  byAbbr: Map<string, string>;
} | null = null;

function generatedUniversityAbbreviations() {
  if (generatedAbbreviationsCache) return generatedAbbreviationsCache;
  const curatedValues = new Set(
    Object.values(UNIVERSITY_ABBREVIATIONS).map((v) => v.toLowerCase()),
  );
  const candidates = new Map<string, string>(); // name -> abbr
  const namesByAbbr = new Map<string, string[]>();
  const seen = new Set<string>();
  for (const r of load<UniversityRow>("universities.json")) {
    const name = r.name;
    if (seen.has(name)) continue;
    seen.add(name);
    if (UNIVERSITY_ABBREVIATIONS[name] || name.includes("�")) continue;
    const longForm =
      /^University of\b/i.test(name) ||
      /\bUniversity$/.test(name) ||
      /\bInstitute of Technology$/.test(name);
    if (!longForm) continue;
    const words = name
      .replace(/[^A-Za-z0-9 ]/g, " ")
      .split(/\s+/)
      .filter(Boolean)
      .filter((w) => !/^(of|the|at|in|and|by|for|a|an)$/i.test(w));
    if (words.length < 3) continue;
    const abbr = words.map((w) => w[0].toUpperCase()).join("");
    if (abbr.length < 3 || abbr.length > 6) continue;
    if (curatedValues.has(abbr.toLowerCase())) continue;
    candidates.set(name, abbr);
    const list = namesByAbbr.get(abbr) ?? [];
    list.push(name);
    namesByAbbr.set(abbr, list);
  }
  const byName = new Map<string, { name: string; abbr: string }>();
  const byAbbr = new Map<string, string>();
  for (const [name, abbr] of candidates) {
    if ((namesByAbbr.get(abbr)?.length ?? 0) !== 1) continue;
    byName.set(name.toLowerCase(), { name, abbr });
    byAbbr.set(abbr.toLowerCase(), name);
  }
  generatedAbbreviationsCache = { byName, byAbbr };
  return generatedAbbreviationsCache;
}

/** Abbreviation for a dataset university name (curated, else generated). */
export function universityAbbreviation(name: string): string | undefined {
  const direct = UNIVERSITY_ABBREVIATIONS[name];
  if (direct) return direct;
  const lower = name.toLowerCase();
  for (const [n, abbr] of Object.entries(UNIVERSITY_ABBREVIATIONS)) {
    if (n.toLowerCase() === lower) return abbr;
  }
  return generatedUniversityAbbreviations().byName.get(lower)?.abbr;
}

/**
 * Canonical dataset name for a university reference — full name or
 * abbreviation (curated or generated), case-insensitive
 * ("UNT" -> "University of North Texas", "UWF" -> "University of
 * West Florida"). Null when nothing matches.
 */
export function canonicalUniversityName(input: string): string | null {
  const t = input.trim().toLowerCase();
  if (!t) return null;
  for (const [name, abbr] of Object.entries(UNIVERSITY_ABBREVIATIONS)) {
    if (name.toLowerCase() === t || abbr.toLowerCase() === t) return name;
  }
  const generated = generatedUniversityAbbreviations();
  return generated.byName.get(t)?.name ?? generated.byAbbr.get(t) ?? null;
}

/** University picks resolve to their nearest city so the value stays
 *  feed-searchable ("University of North Texas" -> "Denton, TX"). A
 *  curated row city wins over coordinate derivation (see
 *  UniversityRow.city). */
function universityValue(r: UniversityRow): string {
  if (r.city) return r.region ? `${r.city}, ${r.region}` : r.city;
  const near = nearestCity(r.lat, r.lon);
  if (!near) return r.name;
  return near.region ? `${near.name}, ${near.region}` : near.name;
}

/**
 * Prefix matches first, then substring matches. Cities break ties by
 * population (file is pre-sorted). Capped — this backs an autocomplete.
 * Server-only: reads vendored JSON from disk.
 */
export function searchPlaces(
  q: string,
  kind: PlaceKind | PlaceKind[] | "all" = "all",
  limit = 8,
): PlaceResult[] {
  const needle = norm(q.trim());
  if (needle.length < 2) return [];
  const kinds: PlaceKind[] =
    kind === "all" ? ["airport", "city", "university"] : Array.isArray(kind) ? kind : [kind];
  // Exact hits (IATA code, whole city name) outrank prefixes, which
  // outrank substring matches — so "denton" finds Denton, TX, not airfields.
  const exact: PlaceResult[] = [];
  const pref: PlaceResult[] = [];
  const sub: PlaceResult[] = [];
  // The vendored datasets contain duplicate rows (e.g. the same
  // university twice). Identical options render identical React keys
  // downstream and confuse selection, so drop repeats at the source.
  const seen = new Set<string>();
  const consider = (tier: "exact" | "pref" | "sub", r: PlaceResult) => {
    const id = `${r.kind}|${r.title}|${r.sub}`;
    if (seen.has(id)) return;
    seen.add(id);
    ({ exact, pref, sub })[tier].push(r);
  };
  // Stop scanning once all buckets are comfortably full; exact hits are
  // never skipped by an early exit (the bug that hid them).
  const full = () =>
    exact.length >= limit && pref.length >= limit && sub.length >= limit * 3;

  if (kinds.includes("airport")) {
    for (const r of load<AirportRow>("airports.json")) {
      if (full()) break;
      if (norm(r.iata) === needle) {
        consider("exact", {
          kind: "airport",
          title: `${r.name} (${r.iata})`,
          sub: `${r.city}${r.region ? `, ${r.region}` : ""}`,
          value: r.region ? `${r.city}, ${r.region}` : r.city,
          fill: `${r.iata} Airport, ${r.city}${r.region ? `, ${r.region}` : ""}`,
          lat: r.lat,
          lon: r.lon,
        });
      } else if (
        norm(r.name).startsWith(needle) ||
        norm(r.city).startsWith(needle)
      ) {
        consider("pref", {
          kind: "airport",
          title: `${r.name} (${r.iata})`,
          sub: `${r.city}${r.region ? `, ${r.region}` : ""}`,
          value: r.region ? `${r.city}, ${r.region}` : r.city,
          fill: `${r.iata} Airport, ${r.city}${r.region ? `, ${r.region}` : ""}`,
          lat: r.lat,
          lon: r.lon,
        });
      } else if (norm(`${r.iata} ${r.name} ${r.city}`).includes(needle)) {
        consider("sub", {
          kind: "airport",
          title: `${r.name} (${r.iata})`,
          sub: `${r.city}${r.region ? `, ${r.region}` : ""}`,
          value: r.region ? `${r.city}, ${r.region}` : r.city,
          fill: `${r.iata} Airport, ${r.city}${r.region ? `, ${r.region}` : ""}`,
          lat: r.lat,
          lon: r.lon,
        });
      }
    }
  }

  if (kinds.includes("city")) {
    for (const r of load<CityRow>("cities.json")) {
      if (full()) break;
      const n = norm(r.name);
      const a = norm(r.ascii);
      if (n === needle || a === needle) {
        consider("exact", {
          kind: "city",
          title: r.region ? `${r.name}, ${r.region}` : r.name,
          sub: r.country,
          value: r.region ? `${r.name}, ${r.region}` : r.name,
          lat: r.lat,
          lon: r.lon,
        });
      } else if (n.startsWith(needle) || a.startsWith(needle)) {
        consider("pref", {
          kind: "city",
          title: r.region ? `${r.name}, ${r.region}` : r.name,
          sub: r.country,
          value: r.region ? `${r.name}, ${r.region}` : r.name,
          lat: r.lat,
          lon: r.lon,
        });
      } else if (norm(`${r.name} ${r.ascii} ${r.region}`).includes(needle)) {
        consider("sub", {
          kind: "city",
          title: r.region ? `${r.name}, ${r.region}` : r.name,
          sub: r.country,
          value: r.region ? `${r.name}, ${r.region}` : r.name,
          lat: r.lat,
          lon: r.lon,
        });
      }
    }
  }

  if (kinds.includes("university")) {
    for (const r of load<UniversityRow>("universities.json")) {
      if (full()) break;
      const h = norm(r.name);
      if (!h.includes(needle)) continue;
      consider(h.startsWith(needle) ? "pref" : "sub", {
        kind: "university",
        title: `${r.name} · ${universityValue(r)}`,
        sub: r.country,
        value: universityValue(r),
        fill: `${universityAbbreviation(r.name) ?? r.name} · ${universityValue(r)}`,
        lat: r.lat,
        lon: r.lon,
      });
    }
  }

  const merged = [...exact, ...pref, ...sub].slice(0, limit);
  // Multi-kind fairness: the shared scan above fills buckets in dataset
  // order, so a common prefix ("lewis" → Lewiston, Lewisville…) can
  // starve a whole kind out of the capped list. The pick-up / drop-off
  // chips promise cities, airports AND universities in one list, so any
  // requested kind missing from the page gets its top hit swapped onto
  // the tail. Single-kind callers are untouched (kinds.length === 1).
  if (kinds.length > 1) {
    const extras: PlaceResult[] = [];
    for (const k of kinds) {
      if (merged.some((r) => r.kind === k)) continue;
      // Single kind → no repair recursion.
      extras.push(...searchPlaces(q, k, 1));
    }
    if (extras.length > 0) {
      return [...merged.slice(0, limit - extras.length), ...extras].slice(
        0,
        limit,
      );
    }
  }
  return merged;
}
