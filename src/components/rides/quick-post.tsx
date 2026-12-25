"use client";

import {
  useActionState,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal, useFormStatus } from "react-dom";
import { usePathname } from "next/navigation";
import { submitQuickPost } from "@/app/rides/actions";
import { PlaceAutocomplete } from "@/components/places/place-autocomplete";
import { ClearIcon, SearchIcon } from "@/components/places/search-icons";
import { FormStatus } from "@/components/ui/form-status";
import { RouteTimeline } from "@/components/rides/route-timeline";
import { addDays } from "@/lib/pickup-tz";

/**
 * Post draft: everything the wizard holds, so a signed-out submit can
 * stash it locally, survive the sign-in bounce, and reopen at confirm.
 */
export interface PostDraft {
  postMode: "need" | "give";
  fromValue: string;
  toValue: string;
  noteValue: string;
  dateOption: "today" | "tomorrow" | "custom";
  customDate: string;
  timing: "asap" | "anytime" | "at";
  hour: string;
  minute: string;
  ampm: "am" | "pm";
}

export const POST_DRAFT_KEY = "r4r-post-draft";

/** Device-local YYYY-MM-DD (display use only; the server resolves dates). */
function deviceToday(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Continue/Back footer buttons share one style — Back mirrors Continue. */
const FOOTER_BTN =
  "min-h-11 flex-1 rounded-xl text-sm text-muted transition-[transform,color,opacity] duration-150 hover:text-content active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40";

function BackButton({
  onBack,
  className = "",
}: {
  onBack: () => void;
  className?: string;
}) {
  return (
    <button type="button" onClick={onBack} className={`${FOOTER_BTN} ${className}`}>
      ← Back
    </button>
  );
}

function PostButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="min-h-11 flex-1 rounded-xl bg-white text-[15px] font-semibold text-black transition-[transform,opacity] duration-150 hover:opacity-90 active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:min-h-12 sm:text-base"
    >
      {pending ? "Posting…" : "Post"}
    </button>
  );
}

/**
 * Infinitely looping option column (hour / minute). The option set is
 * rendered three times; crossing into an outer copy jumps the scroll by
 * exactly one set height, which reads as continuous. The selected value
 * highlights in every copy; the middle copy centers on mount.
 */
function LoopColumn({
  label,
  options,
  value,
  onPick,
  loop = true,
  align = "center",
  className,
  isOptionDisabled,
  onCenteredDisabledChange,
}: {
  label: string;
  options: string[];
  value: string;
  onPick: (v: string) => void;
  /** Greyed-out, unselectable rows (e.g. past times for today). */
  isOptionDisabled?: (option: string) => boolean;
  /** Reports whether the row currently centered is disabled, so
   *  hosts can disable confirm while an invalid row is centered. */
  onCenteredDisabledChange?: (disabled: boolean) => void;
  /** False for the 2-option AM/PM column: just the two rows, no
   *  looping copies (spacer rows above/below let either center). */
  loop?: boolean;
  /** Horizontal row alignment (date labels right-align toward the
   *  hour column so their edge stays put while scrolling). */
  align?: "center" | "right";
  /** Root flex sizing override (default equal flex-1 columns). */
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Row index (across all copies) sitting at the wheel's center.
  // Only that copy highlights — other copies of the same value
  // (AM/PM repeats every 2 rows) stay dim like any neighbor.
  const [centerIdx, setCenterIdx] = useState(-1);
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reportedCenterDisabled = useRef<boolean | null>(null);
  const reportCenterDisabled = (disabled: boolean) => {
    if (reportedCenterDisabled.current !== disabled) {
      reportedCenterDisabled.current = disabled;
      onCenteredDisabledChange?.(disabled);
    }
  };

  useEffect(
    () => () => {
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [],
  );

  // Enough copies to scroll indefinitely at any option count: the
  // 2-option AM/PM set needs many more repeats than hour/minute.
  const COPIES = loop
    ? Math.max(3, Math.ceil(24 / options.length))
    : 1;
  const MIDDLE = Math.floor(COPIES / 2);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const items = el.querySelectorAll("[data-loop-item]");
    const idx = options.findIndex((o) => o === value) + options.length * MIDDLE;
    const target = items[idx];
    if (target instanceof HTMLElement) {
      el.scrollTop =
        target.offsetTop - el.clientHeight / 2 + target.clientHeight / 2;
      setCenterIdx(idx);
      reportCenterDisabled(
        isOptionDisabled?.(options[idx % options.length]) ?? false,
      );
    }
    // Mount-only centering; afterwards the user owns the scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const onScroll = () => {
    const el = ref.current;
    if (!el || el.scrollHeight <= 0) return;
    if (loop) {
      const setH = el.scrollHeight / COPIES;
      if (el.scrollTop < setH * (MIDDLE - 0.5)) el.scrollTop += setH;
      else if (el.scrollTop + el.clientHeight > setH * (MIDDLE + 1.5))
        el.scrollTop -= setH;
    }
    const center = el.scrollTop + el.clientHeight / 2;
    let nearest = -1;
    let best = Infinity;
    el.querySelectorAll("[data-loop-item]").forEach((it, i) => {
      const t = it as HTMLElement;
      const d = Math.abs(t.offsetTop + t.clientHeight / 2 - center);
      if (d < best) {
        best = d;
        nearest = i;
      }
    });
    if (nearest >= 0) {
      setCenterIdx((prev) => (prev === nearest ? prev : nearest));
      // Wheel selection follows the centered row while scrolling
      // (but never lands on a disabled row, e.g. a past time).
      const centered = options[nearest % options.length];
      if (centered && centered !== value && !isOptionDisabled?.(centered))
        onPick(centered);
      if (centered)
        reportCenterDisabled(isOptionDisabled?.(centered) ?? false);
    }
    // If scrolling settles with a disabled row in the center bar
    // (e.g. a past hour for today), snap back to the nearest
    // selectable row instead of resting on the greyed-out value.
    if (isOptionDisabled) {
      if (settleTimer.current) clearTimeout(settleTimer.current);
      settleTimer.current = setTimeout(() => {
        const el2 = ref.current;
        if (!el2) return;
        const items = el2.querySelectorAll("[data-loop-item]");
        const c = el2.scrollTop + el2.clientHeight / 2;
        let near = -1;
        let best2 = Infinity;
        items.forEach((it, i) => {
          const t = it as HTMLElement;
          const d = Math.abs(t.offsetTop + t.clientHeight / 2 - c);
          if (d < best2) {
            best2 = d;
            near = i;
          }
        });
        if (near < 0 || !isOptionDisabled(options[near % options.length]))
          return;
        let target = -1;
        let best3 = Infinity;
        items.forEach((it, i) => {
          if (isOptionDisabled(options[i % options.length])) return;
          const d = Math.abs(i - near);
          if (d < best3) {
            best3 = d;
            target = i;
          }
        });
        const t = items[target] as HTMLElement | undefined;
        if (t) {
          el2.scrollTo({
            top: t.offsetTop - el2.clientHeight / 2 + t.clientHeight / 2,
            behavior: "smooth",
          });
        }
      }, 120);
    }
  };

  return (
    <div
      className={`flex min-w-0 flex-col overflow-hidden ${className ?? "flex-1"}`}
    >
      <p className="sr-only">{label}</p>
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        onScroll={onScroll}
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain [scroll-snap-type:y_mandatory] [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]"
      >
        {!loop ? (
          <span aria-hidden="true" className="block h-11 shrink-0" />
        ) : null}
        {Array.from({ length: COPIES }).flatMap((_, copy) =>
          options.map((o, oi) => {
            const disabledOpt = isOptionDisabled?.(o) ?? false;
            const isCenter =
              o === value && centerIdx === copy * options.length + oi;
            return (
              <button
                key={`${copy}-${o}`}
                type="button"
                data-loop-item
                role="option"
                aria-selected={o === value}
                disabled={disabledOpt}
                onClick={(e) => {
                  onPick(o);
                  // Wheel behavior: tapping a visible row scrolls it
                  // into the center selection bar.
                  const el = ref.current;
                  if (el) {
                    el.scrollTo({
                      top:
                        e.currentTarget.offsetTop -
                        el.clientHeight / 2 +
                        e.currentTarget.clientHeight / 2,
                      behavior: "smooth",
                    });
                  }
                }}
                className={`flex min-h-11 w-full shrink-0 snap-center items-center ${align === "right" ? "justify-end pr-3 text-right text-[13px]" : "justify-center text-center text-lg"} whitespace-nowrap leading-none transition-[color] duration-150 ${
                  disabledOpt
                    ? "text-white/15"
                    : isCenter
                      ? "font-semibold text-white"
                      : "text-white/35 hover:text-white/70"
                }`}
              >
                {o}
              </button>
            );
          }),
        )}
        {!loop ? (
          <span aria-hidden="true" className="block h-11 shrink-0" />
        ) : null}
      </div>
    </div>
  );
}

/** Full USPS street-suffix map (lowercase key → postal abbreviation). */
const STREET_SUFFIX_ABBR: Record<string, string> = {
  alley: "Aly",
  annex: "Anx",
  arcade: "Arc",
  avenue: "Ave",
  bayou: "Byu",
  beach: "Bch",
  bend: "Bnd",
  bluff: "Blf",
  bluffs: "Blfs",
  bottom: "Btm",
  boulevard: "Blvd",
  branch: "Br",
  bridge: "Brg",
  brook: "Brk",
  brooks: "Brks",
  burg: "Bg",
  burgs: "Bgs",
  bypass: "Byp",
  camp: "Cp",
  canyon: "Cyn",
  cape: "Cpe",
  causeway: "Cswy",
  center: "Ctr",
  centers: "Ctrs",
  circle: "Cir",
  circles: "Cirs",
  cliff: "Clf",
  cliffs: "Clfs",
  club: "Clb",
  common: "Cmn",
  commons: "Cmns",
  corner: "Cor",
  corners: "Cors",
  course: "Crse",
  court: "Ct",
  courts: "Cts",
  cove: "Cv",
  coves: "Cvs",
  creek: "Crk",
  crescent: "Cres",
  crest: "Crst",
  crossing: "Xing",
  crossroad: "Xrd",
  crossroads: "Xrds",
  curve: "Curv",
  dale: "Dl",
  dam: "Dm",
  divide: "Dv",
  drive: "Dr",
  drives: "Drs",
  estate: "Est",
  estates: "Ests",
  expressway: "Expy",
  extension: "Ext",
  extensions: "Exts",
  fall: "Fall",
  falls: "Fls",
  ferry: "Fry",
  field: "Fld",
  fields: "Flds",
  flat: "Flt",
  flats: "Flts",
  ford: "Frd",
  fords: "Frds",
  forest: "Frst",
  forge: "Frg",
  forges: "Frgs",
  fork: "Frk",
  forks: "Frks",
  fort: "Ft",
  freeway: "Fwy",
  garden: "Gdn",
  gardens: "Gdns",
  gateway: "Gtwy",
  glen: "Gln",
  glens: "Glns",
  green: "Grn",
  greens: "Grns",
  grove: "Grv",
  groves: "Grvs",
  harbor: "Hbr",
  harbors: "Hbrs",
  haven: "Hvn",
  heights: "Hts",
  highway: "Hwy",
  hill: "Hl",
  hills: "Hls",
  hollow: "Holw",
  inlet: "Inlt",
  island: "Is",
  islands: "Iss",
  isle: "Isle",
  junction: "Jct",
  junctions: "Jcts",
  key: "Ky",
  keys: "Kys",
  knoll: "Knl",
  knolls: "Knls",
  lake: "Lk",
  lakes: "Lks",
  land: "Land",
  lane: "Ln",
  light: "Lgt",
  lights: "Lgts",
  loaf: "Lf",
  lock: "Lck",
  locks: "Lcks",
  lodge: "Ldg",
  loop: "Loop",
  mall: "Mall",
  manor: "Mnr",
  manors: "Mnrs",
  meadow: "Mdw",
  meadows: "Mdws",
  mews: "Mews",
  mill: "Ml",
  mills: "Mls",
  mission: "Msn",
  motorway: "Mtwy",
  mount: "Mt",
  mountain: "Mtn",
  mountains: "Mtns",
  neck: "Nck",
  orchard: "Orch",
  oval: "Ovl",
  overpass: "Opas",
  park: "Park",
  parks: "Park",
  parkway: "Pkwy",
  parkways: "Pkwy",
  pass: "Pass",
  passage: "Psge",
  path: "Path",
  pike: "Pike",
  pine: "Pne",
  pines: "Pnes",
  place: "Pl",
  plain: "Pln",
  plains: "Plns",
  plaza: "Plz",
  point: "Pt",
  points: "Pts",
  port: "Prt",
  ports: "Prts",
  prairie: "Pr",
  radial: "Radl",
  ramp: "Ramp",
  ranch: "Rnch",
  rapid: "Rpds",
  rapids: "Rpds",
  rest: "Rst",
  ridge: "Rdg",
  ridges: "Rdgs",
  river: "Riv",
  road: "Rd",
  roads: "Rds",
  route: "Rte",
  row: "Row",
  rue: "Rue",
  run: "Run",
  shoal: "Shl",
  shoals: "Shls",
  shore: "Shr",
  shores: "Shrs",
  skyway: "Skwy",
  spring: "Spg",
  springs: "Spgs",
  spur: "Spur",
  spurs: "Spur",
  square: "Sq",
  squares: "Sqs",
  stravenue: "Stra",
  stream: "Strm",
  street: "St",
  streets: "Sts",
  summit: "Smt",
  terrace: "Ter",
  throughway: "Trwy",
  trace: "Trce",
  track: "Trak",
  trafficway: "Trfy",
  trail: "Trl",
  trailer: "Trlr",
  tunnel: "Tunl",
  turnpike: "Tpke",
  underpass: "Upas",
  union: "Un",
  unions: "Uns",
  valley: "Vly",
  valleys: "Vlys",
  viaduct: "Via",
  view: "Vw",
  views: "Vws",
  village: "Vlg",
  villages: "Vlgs",
  ville: "Vl",
  vista: "Vis",
  walk: "Walk",
  walks: "Walk",
  wall: "Wall",
  way: "Way",
  ways: "Ways",
  well: "Wl",
  wells: "Wls",
};

// Longest-first so plurals match before singulars ("streets" → "Sts",
// not "street" → "St" leaving a stray "s").
const STREET_SUFFIX_RE = new RegExp(
  `\\b(${Object.keys(STREET_SUFFIX_ABBR).sort((a, b) => b.length - a.length).join("|")})\\b`,
  "gi",
);

/** Shorten every whole-word street suffix in one pass (USPS postal set). */
function abbrStreet(street: string): string {
  return street.replace(
    STREET_SUFFIX_RE,
    (m) => STREET_SUFFIX_ABBR[m.toLowerCase()] ?? m,
  );
}

/** University/airport picks fill as "UNT · Denton, TX" / "ORD Airport,
 *  Chicago, IL" — show those in full (shortAddress would drop the
 *  state); street addresses shorten as before. */
function displayAddress(addr: string): string {
  const t = addr.trim();
  if (/^[A-Z]{3}\s+Airport,/.test(t) || t.includes(" · ")) return t;
  return shortAddress(t);
}

function shortAddress(addr: string): string {
  const parts = addr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";
  if (parts.length === 1) return abbrStreet(parts[0]);
  return `${abbrStreet(parts[0])}, ${parts[1]}`;
}

const US_STATE_ABBR: Record<string, string> = {
  alabama: "AL",
  alaska: "AK",
  arizona: "AZ",
  arkansas: "AR",
  california: "CA",
  colorado: "CO",
  connecticut: "CT",
  delaware: "DE",
  "district of columbia": "DC",
  florida: "FL",
  georgia: "GA",
  hawaii: "HI",
  idaho: "ID",
  illinois: "IL",
  indiana: "IN",
  iowa: "IA",
  kansas: "KS",
  kentucky: "KY",
  louisiana: "LA",
  maine: "ME",
  maryland: "MD",
  massachusetts: "MA",
  michigan: "MI",
  minnesota: "MN",
  mississippi: "MS",
  missouri: "MO",
  montana: "MT",
  nebraska: "NE",
  nevada: "NV",
  "new hampshire": "NH",
  "new jersey": "NJ",
  "new mexico": "NM",
  "new york": "NY",
  "north carolina": "NC",
  "north dakota": "ND",
  ohio: "OH",
  oklahoma: "OK",
  oregon: "OR",
  pennsylvania: "PA",
  "rhode island": "RI",
  "south carolina": "SC",
  "south dakota": "SD",
  tennessee: "TN",
  texas: "TX",
  utah: "UT",
  vermont: "VT",
  virginia: "VA",
  washington: "WA",
  "west virginia": "WV",
  wisconsin: "WI",
  wyoming: "WY",
};

/**
 * Shorten a picked full address for the input box: drop the trailing
 * country ("United States"), abbreviate the street suffix (Drive ->
 * Dr, Street -> St, ...), and convert the state name in the final
 * part to its code (Tennessee 37027 -> TN 37027). Everything else
 * (house number, city, ZIP) stays so the server geocoder still
 * receives a complete address.
 */
function shortenPickedAddress(addr: string): string {
  const parts = addr
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0) return "";
  while (/^(united states|usa|us)$/i.test(parts[parts.length - 1])) {
    parts.pop();
  }
  if (parts.length === 0) return "";
  parts[0] = abbrStreet(parts[0]);
  if (parts.length > 1) {
    const last = parts[parts.length - 1];
    const m = last.match(/^([A-Za-z][A-Za-z .]*?)(?:\s+(\d{5}(?:-\d{4})?))?$/);
    const abbr = m ? US_STATE_ABBR[m[1].trim().toLowerCase()] : undefined;
    if (m && abbr) {
      parts[parts.length - 1] = `${abbr}${m[2] ? ` ${m[2]}` : ""}`;
    }
  }
  return parts.join(", ");
}

/**
 * Stepped post wizard opened from the dock + button: mode → places →
 * date & time → note/review. Single-choice steps advance on tap; the
 * places step continues when both addresses are long enough to geocode;
 * the date & time step continues once a date and a timing are picked;
 * the note step posts. Footer Back (beside Continue/Post) walks back. The dock +/X
 * toggle and the in-card X close it — backdrop taps and navigation
 * leave it open. A successful post redirects behind it; the user
 * closes via X.
 */
export function QuickPost({
  initialDraft = null,
  onDone = null,
  onClose = null,
}: {
  initialDraft?: PostDraft | null;
  /** Called after a successful post instead of navigating away, so the
   *  host (the dock) can simply close the popup. */
  onDone?: (() => void) | null;
  /** In-card X, shown on every step. The host closes the popup (and
   *  clears any saved draft, same as the dock toggle). */
  onClose?: (() => void) | null;
}) {
  // Portal out of the dock: its -translate-x-1/2 wrapper traps fixed
  // descendants, so without this the overlay anchors to the little dock
  // bar instead of the viewport. Mounts post-hydration (microtask, not a
  // sync setState) so SSR stays clean.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    let live = true;
    Promise.resolve().then(() => {
      if (live) setMounted(true);
    });
    return () => {
      live = false;
    };
  }, []);
  const [state, formAction] = useActionState(submitQuickPost, {});
  const [step, setStep] = useState(initialDraft ? 4 : 0);
  const [postMode, setPostMode] = useState<"need" | "give" | null>(
    initialDraft?.postMode ?? null,
  );
  const [timing, setTiming] = useState<"asap" | "anytime" | "at" | null>(
    // "anytime" is no longer offered; stale drafts restore unpicked.
    initialDraft?.timing === "anytime" ? null : (initialDraft?.timing ?? null),
  );
  // Controlled address fields so they can carry the shared autocomplete.
  // Address picks fill the complete address; the action geocodes it.
  const [fromValue, setFromValue] = useState(initialDraft?.fromValue ?? "");
  const [toValue, setToValue] = useState(initialDraft?.toValue ?? "");
  const [noteValue, setNoteValue] = useState(initialDraft?.noteValue ?? "");
  // Ride day: Today / Tomorrow / explicit date (day-after-tomorrow on).
  const [dateOption, setDateOption] = useState<
    "today" | "tomorrow" | "custom"
  >(initialDraft?.dateOption ?? "today");
  const [customDate, setCustomDate] = useState(initialDraft?.customDate ?? "");
  // Tracks a submitted form so the action outcome (success navigation or
  // terminal error) can clear the saved draft exactly once. A ref, not
  // state: flipping state here would cascade renders.
  const submittedRef = useRef(false);
  // 12-hour clock. Defaults to the current local time rounded up to the
  // next 5 minutes; the hidden ride_time field carries HH:MM 24h for the
  // action (existing contract).
  const now = new Date();
  const [hour, setHour] = useState(() => {
    if (initialDraft) return initialDraft.hour;
    const h = now.getHours() % 12 || 12;
    return String(h);
  });
  const [minute, setMinute] = useState(() => {
    if (initialDraft) return initialDraft.minute;
    const m = Math.ceil(now.getMinutes() / 5) * 5;
    return String(m % 60).padStart(2, "0");
  });
  const [ampm, setAmpm] = useState(() =>
    initialDraft ? initialDraft.ampm : now.getHours() < 12 ? "am" : "pm",
  );
  // Wheel picker edits a draft; the ✓ commits it, ✕/outside discards.
  const [draftHour, setDraftHour] = useState(hour);
  const [draftMinute, setDraftMinute] = useState(minute);
  const [draftAmpm, setDraftAmpm] = useState(ampm);
  const [draftDate, setDraftDate] = useState("");
  // Per-column: is a disabled (past) row currently centered in the
  // wheel? Any true disables the ✓ until scrolling settles valid.
  const [centerDisabled, setCenterDisabled] = useState({
    hour: false,
    minute: false,
    ampm: false,
  });
  const [clockOpen, setClockOpen] = useState(false);
  // Either address dropdown being popped up hides the close X below
  // the card (both fields share this flag via onOpenChange); the
  // combined date+time wheel hides it too (it overlaps the X's spot).
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const clockBoxRef = useRef<HTMLDivElement>(null);
  // Note box auto-grows with its content — no internal scrolling.
  const noteRef = useRef<HTMLTextAreaElement | null>(null);
  const autosizeNote = () => {
    const el = noteRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight}px`;
  };
  useEffect(() => {
    if (step === 4) autosizeNote();
  }, [step]);  useEffect(() => {
    if (!clockOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!clockBoxRef.current?.contains(e.target as Node))
        setClockOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [clockOpen]);
  const rideTime24 = (() => {
    const h = parseInt(hour, 10) % 12;
    return `${String(ampm === "pm" ? h + 12 : h).padStart(2, "0")}:${minute}`;
  })();
  const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
  const MINUTES = Array.from({ length: 12 }, (_, i) =>
    String(i * 5).padStart(2, "0"),
  );
  const displayTime = `${hour}:${minute} ${ampm.toUpperCase()}`;

  // Combined wheel's date column: the next 30 days starting today
  // ("Today", "Tomorrow", then "Wed, Dec 23" style). The currently
  // selected date as ISO, for snapshotting the wheel draft on open.
  const todayISO = deviceToday();
  // Past-time guard for the wheel: when the picked date is today,
  // times already past are greyed out and unselectable.
  const nowMinsOfDay = now.getHours() * 60 + now.getMinutes();
  const minsOfDay = (h: string, min: string, ap: string) =>
    ((parseInt(h, 10) % 12) + (ap === "pm" ? 12 : 0)) * 60 + parseInt(min, 10);
  const timeIsPast = (h: string, min: string, ap: string) =>
    draftDate === todayISO && minsOfDay(h, min, ap) < nowMinsOfDay;
  const draftIsPast = timeIsPast(draftHour, draftMinute, draftAmpm);
  const selectedISO = () =>
    dateOption === "today"
      ? todayISO
      : dateOption === "tomorrow"
        ? addDays(todayISO, 1)
        : customDate || addDays(todayISO, 2);
  const {
    labels: dateLabels,
    labelByISO: dateLabelByISO,
    isoByLabel: isoByDateLabel,
  } = useMemo(() => {
    const base = deviceToday();
    const labels: string[] = [];
    const labelByISO: Record<string, string> = {};
    const isoByLabel: Record<string, string> = {};
    for (let i = 0; i < 30; i++) {
      const iso = addDays(base, i);
      const [y, m, d] = iso.split("-").map(Number);
      const label =
        i === 0
          ? "Today"
          : i === 1
            ? "Tomorrow"
            : new Date(Date.UTC(y, m - 1, d))
              .toLocaleDateString("en-US", {
                weekday: "short",
                month: "short",
                day: "numeric",
                timeZone: "UTC",
              });
      labels.push(label);
      labelByISO[iso] = label;
      isoByLabel[label] = iso;
    }
    return { labels, labelByISO, isoByLabel };
  }, []);

  const saveDraft = () => {
    if (!postMode) return;
    const draft: PostDraft = {
      postMode,
      fromValue,
      toValue,
      noteValue,
      dateOption,
      customDate,
      timing: timing ?? "at",
      hour,
      minute,
      ampm,
    };
    try {
      localStorage.setItem(POST_DRAFT_KEY, JSON.stringify(draft));
    } catch {
      // Private mode etc: the post still submits, just without restore.
    }
  };

  const clearDraft = () => {
    try {
      localStorage.removeItem(POST_DRAFT_KEY);
    } catch {
      // ignore
    }
  };

  // While the post popup is open all feed chrome stands down — search
  // bar, recenter, map credit, pin sheet, error card — and returns on
  // close, leaving only the map behind the panel (no dim, no blur).
  // Map markers hide too, via the r4r-post-open body class (globals.css).
  // Mount/unmount maps exactly to open/close (the dock renders this only
  // when postOpen), so no event contract is needed.
  useEffect(() => {
    document.body.classList.add("r4r-post-open");
    const els = [
      ...document.querySelectorAll(
        "[data-feed-search],[data-recenter],[data-map-credit],[data-pin-sheet],[data-feed-error]",
      ),
    ];
    const prev = els.map((el) => (el as HTMLElement).style.display);
    els.forEach((el) => {
      (el as HTMLElement).style.display = "none";
    });
    return () => {
      document.body.classList.remove("r4r-post-open");
      els.forEach((el, i) => {
        (el as HTMLElement).style.display = prev[i] ?? "";
      });
    };
  }, []);

  // Action outcome: success clears the draft and hands control back
  // (the detail page is gone pending redesign, so there is nowhere to
  // navigate — the popup simply closes). A terminal error also clears
  // the draft so it can't reopen stale. A signed-out submit redirects
  // server-side with no state update, so the saved draft survives for
  // the post-login restore.
  useEffect(() => {
    if (!submittedRef.current) return;
    // Only release the submit lock on a terminal outcome. (This effect
    // also re-runs when onDone's identity changes mid-flight; releasing
    // then would let a second tap submit a duplicate post.)
    if (state.ok && state.rideId) {
      submittedRef.current = false;
      clearDraft();
      onDone?.();
    } else if (state.error || state.fieldErrors) {
      submittedRef.current = false;
      clearDraft();
    }
  }, [state, onDone]);

  const addrPlaceholder =
    postMode === "need"
      ? "Complete address is required for accuracy"
      : "City, University or Airport";
  const optPlaceholder =
    postMode === "need"
      ? "Write something..\n'I have luggage' or 'Need 2 seats'"
      : "Write something..\n'Space for 3' or 'Leaving on time'";

  const pill = (active: boolean) =>
    `min-h-10 flex-1 rounded-xl border px-2 text-[13px] font-medium transition-[transform,background-color,border-color,color] duration-150 active:scale-[0.97] sm:min-h-11 sm:px-3 sm:text-sm ${
      active
        ? "border-white bg-white text-black"
        : "border-white/10 text-muted hover:border-white/20 hover:text-content active:text-white"
    }`;

  const placesReady =
    fromValue.trim().length >= 5 && toValue.trim().length >= 5;

  // Header flow: New Post > Route > Date & Time > Add Note & Review.
  // Legacy step 3 (the old separate timing step) folds into step 2.
  const flowStep = step === 3 ? 2 : step;

  // Pitch-black backdrop applies on /rides only (not the home page,
  // where the map stays visible behind the panel).
  const pathname = usePathname();

  if (!mounted) return null;
  return createPortal(
    // All feed chrome (search, dock, recenter, credit, pin sheet)
    // hides while the form is open. On /rides the solid black
    // backdrop also covers the map — pitch black behind the panel;
    // on the home page the layer stays transparent so the map
    // remains visible. Padding reserves the bar zones so the panel
    // never slides under either one.
    <div className="pointer-events-none fixed inset-0 z-30">
      <div
        aria-hidden="true"
        className={pathname === "/rides" ? "absolute inset-0 bg-black" : "absolute inset-0"}
      />
      <div className="pointer-events-auto absolute inset-0 overflow-y-auto px-4 py-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] sm:px-6 sm:py-6">
        <div className="flex min-h-full">
          <div className="m-auto w-full max-w-[510px] sm:max-w-[576px]">
            <div data-quickpost-panel className="animate-panel-in glass-dark relative overscroll-contain rounded-[18px] border border-white/15 p-6 opacity-90 sm:p-12">
            <form
              action={formAction}
              onSubmit={(e) => {
                // Re-entry guard: a fast second tap/Enter before the
                // pending state disables Post must not dispatch a
                // second action (duplicate posts). The lock releases
                // only on a terminal outcome (effect above).
                if (submittedRef.current) {
                  e.preventDefault();
                  return;
                }
                submittedRef.current = true;
                saveDraft();
              }}
              className="flex flex-col gap-3 sm:gap-6"
            >
              {/* Header: full-width one-line step flow. The close X
                  lives outside/below the card (see below the panel). */}
              {onClose ? (
                <div className="pb-[18px] sm:pb-9">
                  <nav aria-label="Post progress" className="min-w-0">
                    <ol className="flex flex-wrap items-center justify-center gap-x-1 whitespace-normal text-[10px] leading-4 sm:flex-nowrap sm:gap-x-1.5 sm:text-xs sm:leading-5 sm:whitespace-nowrap">
                      {(
                        [
                          { label: "New Post", step: 0 },
                          { label: "Route", step: 1 },
                          { label: "Date & Time", step: 2 },
                          { label: "Add Note & Review", step: 4 },
                        ] as const
                      ).map((s, i, arr) => (
                        <li key={s.label} className="flex items-center gap-1 sm:gap-1.5">
                          <span
                            aria-current={flowStep === s.step ? "step" : undefined}
                            className={
                              flowStep === s.step
                                ? "font-semibold text-white"
                                : "text-white/40"
                            }
                          >
                            {s.label}
                          </span>
                          {i < arr.length - 1 ? (
                            <span aria-hidden="true" className="text-white/30">
                              &gt;
                            </span>
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </nav>
                </div>
              ) : null}
              <input type="hidden" name="postMode" value={postMode ?? "need"} />
              <input type="hidden" name="timing" value={timing ?? "at"} />
              <input type="hidden" name="ride_time" value={rideTime24} />
              <input type="hidden" name="date_option" value={dateOption} />
              <input
                type="hidden"
                name="custom_date"
                value={dateOption === "custom" ? customDate : ""}
              />
              {/* Step-1 address fields unmount once you advance, so carry
                  their controlled values here — otherwise the submit sees
                  empty from/to and wrongly reports "enter a full pickup
                  address" no matter what was typed. */}
              {step !== 1 ? (
                <>
                  <input type="hidden" name="from_address" value={fromValue} />
                  <input type="hidden" name="to_address" value={toValue} />
                </>
              ) : null}

              {step === 0 ? (
                <div className="flex flex-col gap-4" role="group" aria-label="Post type">
                  {(["need", "give"] as const).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => {
                        setPostMode(m);
                        setStep(1);
                      }}
                      aria-pressed={postMode === m}
                      className={`${pill(postMode === m)} flex min-h-[66px] items-center justify-center px-3 text-[19.5px] font-bold! sm:min-h-[66px] sm:px-[18px] sm:text-[21px]`}
                    >
                      {m === "need" ? "I need a ride" : "I give ride"}
                    </button>
                  ))}
                </div>
              ) : null}

              {step === 1 ? (
                <>
                  {/* Route dots left of both search boxes; the rail's
                      top/bottom padding centers each dot on its input. */}
                  <div className="flex gap-2.5">
                    <div
                      aria-hidden="true"
                      className="flex shrink-0 flex-col items-center pb-[24px] pt-[24px] sm:pb-[32px] sm:pt-[32px]"
                    >
                      <span className="r4r-route-dot size-1.5 rounded-full border border-white/50" />
                      <span className="r4r-route-line w-px flex-1 bg-white/25" />
                      <span className="r4r-route-dot r4r-route-dot-late size-1.5 rounded-full border border-white/50" />
                    </div>
                    <div
                      className={`flex min-w-0 flex-1 flex-col ${postMode === "give" ? "gap-8" : "gap-4"}`}
                    >
                  <fieldset className="flex items-center rounded-lg border border-white/15 px-2 py-1 sm:py-3">
                    <span className="ml-1 mr-0.5 shrink-0 text-faint">
                      <SearchIcon size={20} />
                    </span>
                    {postMode === "give" ? (
                      <PlaceAutocomplete
                        name="from_address"
                        value={fromValue}
                        onValueChange={setFromValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        placeholder={addrPlaceholder}
                        ariaLabel="Pickup place"
                        kind="all"
                        variant="default"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:text-left placeholder:truncate placeholder:text-[11px] sm:placeholder:text-xs"
                      />
                    ) : (
                      <PlaceAutocomplete
                        name="from_address"
                        value={fromValue}
                        onValueChange={setFromValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        placeholder={addrPlaceholder}
                        ariaLabel="Pickup address"
                        fillTransform={shortenPickedAddress}
                        source="address"
                        nearViewer
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:text-left placeholder:truncate placeholder:text-[10px]"
                      />
                    )}
                  </fieldset>
                  {postMode === "need" ? (
                    <p className="my-1 text-center text-[8px] text-muted">
                      Don&apos;t worry, address information is kept private.
                    </p>
                  ) : null}
                  <fieldset className="flex items-center rounded-lg border border-white/15 px-2 py-1 sm:py-3">
                    <span className="ml-1 mr-0.5 shrink-0 text-faint">
                      <SearchIcon size={20} />
                    </span>
                    {postMode === "give" ? (
                      <PlaceAutocomplete
                        name="to_address"
                        value={toValue}
                        onValueChange={setToValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        placeholder={addrPlaceholder}
                        ariaLabel="Drop-off place"
                        kind="all"
                        variant="default"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:text-left placeholder:truncate placeholder:text-[11px] sm:placeholder:text-xs"
                      />
                    ) : (
                      <PlaceAutocomplete
                        name="to_address"
                        value={toValue}
                        onValueChange={setToValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        placeholder={addrPlaceholder}
                        ariaLabel="Drop-off address"
                        fillTransform={shortenPickedAddress}
                        source="address"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:text-left placeholder:truncate placeholder:text-[10px]"
                      />
                    )}
                  </fieldset>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <BackButton onBack={() => setStep(0)} />
                    <button
                      type="button"
                      onClick={() => placesReady && setStep(2)}
                      disabled={!placesReady}
                      className={FOOTER_BTN}
                    >
                      Continue →
                    </button>
                  </div>
                </>
              ) : null}

              {step === 2 ? (
                <>
                  <div className="relative" ref={clockBoxRef}>
                    <div
                      className="flex flex-col gap-6"
                      role="group"
                      aria-label="Date and time"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          // ASAP is today-only, so it also pins the date.
                          setDateOption("today");
                          setCustomDate("");
                          setTiming("asap");
                          setClockOpen(false);
                        }}
                        aria-pressed={timing === "asap"}
                        className={`${pill(timing === "asap")} flex min-h-[54px] flex-1 items-center justify-center sm:min-h-[70px]`}
                      >
                        AS SOON AS POSSIBLE
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          if (timing === "at" && clockOpen) {
                            // Re-tap closes without committing the draft.
                            setClockOpen(false);
                            return;
                          }
                          setDraftDate(selectedISO());
                          setDraftHour(hour);
                          setDraftMinute(minute);
                          setDraftAmpm(ampm);
                          setTiming("at");
                          setClockOpen(true);
                        }}
                        aria-pressed={timing === "at"}
                        aria-expanded={timing === "at" && clockOpen}
                        className={`${pill(timing === "at")} flex min-h-[54px] flex-1 items-center justify-center sm:min-h-[70px]`}
                      >
                        {timing === "at"
                          ? clockOpen
                            ? // Live-preview the wheel draft as it scrolls.
                              `${dateLabelByISO[draftDate] ?? "Date and Time"} · ${draftHour}:${draftMinute} ${draftAmpm.toUpperCase()}`
                            : `${dateLabelByISO[selectedISO()] ?? "Date and Time"} · ${displayTime}`
                          : "Date and Time"}
                      </button>
                    </div>
                    {timing === "at" && clockOpen ? (
                      <div className="animate-popover-in glass-dark absolute right-0 top-full z-50 mt-1.5 flex w-[390px] max-w-full flex-col overflow-hidden rounded-[20px] border border-white/15 p-4">
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            aria-label="Cancel date and time"
                            onClick={() => setClockOpen(false)}
                            className="flex size-11 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white transition-[transform,background-color] duration-150 hover:bg-white/10 active:scale-95"
                          >
                            <ClearIcon size={18} />
                          </button>
                          <p className="text-sm font-semibold">Date & Time</p>
                          <button
                            type="button"
                            aria-label="Confirm date and time"
                            disabled={
                              draftIsPast ||
                              centerDisabled.hour ||
                              centerDisabled.minute ||
                              centerDisabled.ampm
                            }
                            onClick={() => {
                              setHour(draftHour);
                              setMinute(draftMinute);
                              setAmpm(draftAmpm);
                              if (draftDate === todayISO) {
                                setDateOption("today");
                                setCustomDate("");
                              } else if (
                                draftDate === addDays(todayISO, 1)
                              ) {
                                setDateOption("tomorrow");
                                setCustomDate("");
                              } else if (draftDate) {
                                setDateOption("custom");
                                setCustomDate(draftDate);
                              }
                              setClockOpen(false);
                            }}
                            className="flex size-11 items-center justify-center rounded-full bg-white text-black transition-transform duration-150 active:scale-95 disabled:pointer-events-none disabled:opacity-40"
                          >
                            <svg
                              width="20"
                              height="20"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              aria-hidden="true"
                            >
                              <path d="M4 12.5l5 5L20 6.5" />
                            </svg>
                          </button>
                        </div>
                        <div className="relative mt-3 flex h-[132px]">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-1/2 h-11 -translate-y-1/2 rounded-xl border border-hairline"
                          />
                          <LoopColumn
                            label="Date"
                            loop={false}
                            align="right"
                            className="flex-[1.8]"
                            options={dateLabels}
                            value={dateLabelByISO[draftDate] ?? dateLabels[0]}
                            onPick={(label) => {
                              const iso = isoByDateLabel[label];
                              if (iso) setDraftDate(iso);
                            }}
                          />
                          {(
                            [
                              ["Hour", HOURS, draftHour, setDraftHour],
                              ["Minute", MINUTES, draftMinute, setDraftMinute],
                            ] as const
                          ).map(([label, opts, current, set]) => (
                            <LoopColumn
                              key={label}
                              label={label}
                              className="flex-[0.85]"
                              options={[...opts]}
                              value={current}
                              onPick={set}
                              isOptionDisabled={(o) =>
                                label === "Hour"
                                  ? timeIsPast(o, draftMinute, draftAmpm)
                                  : timeIsPast(draftHour, o, draftAmpm)
                              }
                              onCenteredDisabledChange={(d) =>
                                setCenterDisabled((prev) =>
                                  label === "Hour"
                                    ? prev.hour === d
                                      ? prev
                                      : { ...prev, hour: d }
                                    : prev.minute === d
                                      ? prev
                                      : { ...prev, minute: d },
                                )
                              }
                            />
                          ))}
                          <LoopColumn
                            label="AM/PM"
                            loop={false}
                            isOptionDisabled={(o) =>
                              timeIsPast(
                                draftHour,
                                draftMinute,
                                o.toLowerCase(),
                              )
                            }
                            options={["AM", "PM"]}
                            onCenteredDisabledChange={(d) =>
                              setCenterDisabled((prev) =>
                                prev.ampm === d ? prev : { ...prev, ampm: d },
                              )
                            }
                            value={draftAmpm.toUpperCase()}
                            onPick={(v) =>
                              setDraftAmpm(v.toLowerCase() as "am" | "pm")
                            }
                          />
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="flex gap-2">
                    <BackButton onBack={() => setStep(1)} className="sm:min-h-12" />
                    <button
                      type="button"
                      onClick={() => setStep(4)}
                      disabled={(dateOption === "custom" && !customDate) || !timing}
                      className={`${FOOTER_BTN} sm:min-h-12`}
                    >
                      Continue →
                    </button>
                  </div>
                </>
              ) : null}

              {step === 4 ? (
                <>
                  {/* Confirm summary: what is being posted, in one glance. */}
                  <div
                    title={`${fromValue} → ${toValue}`}
                    className="glass-dark rounded-2xl border border-white/15 px-3 py-2 text-left text-[13px]"
                  >
                    <p>
                      <span
                        className={
                          postMode === "give"
                            ? "font-semibold text-content"
                            : "font-semibold text-[#34c759]"
                        }
                      >
                        {postMode === "give" ? "Ride Available" : "Need Ride"}
                      </span>{" "}
                      <span className="text-white">
                        {timing === "asap" ? (
                          <>
                            · <span className="text-danger">AS SOON AS POSSIBLE</span>
                          </>
                        ) : (
                          <>
                            ·{" "}
                            {dateOption === "today"
                              ? "Today"
                              : dateOption === "tomorrow"
                                ? "Tomorrow"
                                : customDate || "Pick a date"}{" "}
                            · {displayTime}
                          </>
                        )}
                      </span>
                    </p>
                    <RouteTimeline
                      from={displayAddress(fromValue) || "…"}
                      to={displayAddress(toValue) || "…"}
                      title={`${fromValue} → ${toValue}`}
                      className="mt-1 text-[10px] text-muted"
                    />
                  </div>
                  <fieldset className="rounded-2xl border border-white/15 px-3 pb-0.5 sm:pb-3">
                    <legend className="px-1 text-[11px] text-muted sm:text-xs">Note (optional)</legend>
                    <textarea
                      name="description"
                      ref={noteRef}
                      rows={postMode === "need" ? 2 : 1}
                      value={noteValue}
                      onChange={(e) => {
                        setNoteValue(e.target.value);
                        const el = e.target;
                        el.style.height = "auto";
                        el.style.height = `${el.scrollHeight}px`;
                      }}
                      placeholder={optPlaceholder}
                      aria-label="Optional details"
                      enterKeyHint="done"
                      className="input no-scrollbar resize-none overflow-hidden border-0 bg-transparent py-1 text-left text-base leading-relaxed placeholder:text-left placeholder:text-[11px] sm:py-2 sm:placeholder:text-xs"
                    />
                  </fieldset>

                  <FormStatus error={state.error} className="text-center" />
                  <FormStatus
                    error={
                      state.fieldErrors
                        ? Object.values(state.fieldErrors)[0]
                        : undefined
                    }
                    className="text-center"
                  />

                  <div className="flex gap-2">
                    <BackButton onBack={() => setStep(2)} className="sm:min-h-12" />
                    <PostButton />
                  </div>
                </>
              ) : null}
            </form>
          </div>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className={`glass-dark mx-auto mt-3 flex size-11 shrink-0 items-center justify-center rounded-full border border-white/15 p-0 text-muted opacity-90 transition-[transform,color] duration-150 hover:text-content active:scale-95 active:text-white sm:mt-6 ${
                dropdownOpen || (timing === "at" && clockOpen)
                  ? "invisible pointer-events-none"
                  : ""
              }`}
            >
              <ClearIcon size={18} />
            </button>
          ) : null}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
