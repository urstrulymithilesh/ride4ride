"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { createPortal, useFormStatus } from "react-dom";
import { usePathname } from "next/navigation";
import { submitQuickPost } from "@/app/rides/actions";
import { PlaceAutocomplete } from "@/components/places/place-autocomplete";
import { ClearIcon } from "@/components/places/search-icons";
import { FormStatus } from "@/components/ui/form-status";
import { RouteTimeline } from "@/components/rides/route-timeline";
import { addDays, formatMonthDay } from "@/lib/pickup-tz";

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
}: {
  label: string;
  options: string[];
  value: string;
  onPick: (v: string) => void;
  /** False for the 2-option AM/PM column: just the two rows, no
   *  looping copies (spacer rows above/below let either center). */
  loop?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Row index (across all copies) sitting at the wheel's center.
  // Only that copy highlights — other copies of the same value
  // (AM/PM repeats every 2 rows) stay dim like any neighbor.
  const [centerIdx, setCenterIdx] = useState(-1);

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
      // Wheel selection follows the centered row while scrolling.
      const centered = options[nearest % options.length];
      if (centered && centered !== value) onPick(centered);
    }
  };

  return (
    <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
      <p className="sr-only">{label}</p>
      <div
        ref={ref}
        role="listbox"
        aria-label={label}
        onScroll={onScroll}
        className="no-scrollbar relative min-h-0 flex-1 overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,transparent,black_30%,black_70%,transparent)]"
      >
        {Array.from({ length: COPIES }).map((_, copy) => (
          <div key={copy} className="flex flex-col">
            {!loop ? (
              <span aria-hidden="true" className="h-[54px] shrink-0" />
            ) : null}
            {options.map((o, oi) => (
              <button
                key={`${copy}-${o}`}
                type="button"
                data-loop-item
                role="option"
                aria-selected={o === value}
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
                className={`flex min-h-[54px] shrink-0 items-center justify-center text-[28.5px] leading-none transition-[color] duration-150 ${
                  o === value && centerIdx === copy * options.length + oi
                    ? "font-semibold text-white"
                    : "text-white/35 hover:text-white/70"
                }`}
              >
                {o}
              </button>
            ))}
            {!loop ? (
              <span aria-hidden="true" className="h-[54px] shrink-0" />
            ) : null}
          </div>
        ))}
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
    initialDraft?.timing ?? null,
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
  // Calendar popover month cursor (YYYY-MM); starts at the picked
  // date's month, else the earliest selectable month.
  const [calCursor, setCalCursor] = useState(
    () =>
      (initialDraft?.customDate || addDays(deviceToday(), 2)).slice(0, 7),
  );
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
  const [clockOpen, setClockOpen] = useState(false);
  const [dateOpen, setDateOpen] = useState(false);
  // Either address dropdown being popped up hides the close X below
  // the card (both fields share this flag via onOpenChange); the
  // time picker and calendar popovers hide it too (they overlap
  // the X's spot).
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const clockBoxRef = useRef<HTMLDivElement>(null);
  const dateBoxRef = useRef<HTMLDivElement>(null);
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
  useEffect(() => {
    if (!dateOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!dateBoxRef.current?.contains(e.target as Node))
        setDateOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [dateOpen]);
  const rideTime24 = (() => {
    const h = parseInt(hour, 10) % 12;
    return `${String(ampm === "pm" ? h + 12 : h).padStart(2, "0")}:${minute}`;
  })();
  const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
  const MINUTES = Array.from({ length: 60 }, (_, i) =>
    String(i).padStart(2, "0"),
  );
  const displayTime = `${hour}:${minute} ${ampm}`;

  // Calendar popover math: earliest selectable day is the existing
  // custom-date floor (day-after-tomorrow), same as the old input.
  const calMin = addDays(deviceToday(), 2);
  const [calY, calM] = calCursor.split("-").map(Number);
  const calFirstDow = new Date(Date.UTC(calY, calM - 1, 1)).getUTCDay();
  const calDaysInMonth = new Date(Date.UTC(calY, calM, 0)).getUTCDate();
  const calMonthLabel = new Date(Date.UTC(calY, calM - 1, 1)).toLocaleDateString(
    "en-US",
    { month: "long", year: "numeric", timeZone: "UTC" },
  );
  const shiftCalMonth = (delta: number) =>
    setCalCursor((prev) => {
      const [y, m] = prev.split("-").map(Number);
      const t = y * 12 + (m - 1) + delta;
      return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
    });

  const saveDraft = () => {
    if (!postMode) return;
    const draft: PostDraft = {
      postMode,
      fromValue,
      toValue,
      noteValue,
      dateOption,
      customDate,
      timing: timing ?? "anytime",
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
    submittedRef.current = false;
    if (state.ok && state.rideId) {
      clearDraft();
      onDone?.();
    } else if (state.error || state.fieldErrors) {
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
              onSubmit={() => {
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
                    <ol className="flex flex-nowrap items-center justify-center gap-x-1 whitespace-nowrap text-[10px] leading-4 sm:gap-x-1.5 sm:text-xs sm:leading-5">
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
              <input type="hidden" name="timing" value={timing ?? "anytime"} />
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
                      className={`flex min-w-0 flex-1 flex-col ${postMode === "give" ? "gap-4" : "gap-2"}`}
                    >
                  <fieldset className="flex items-center rounded-lg border border-white/15 px-2 py-1 sm:py-3">
                    {postMode === "give" ? (
                      <PlaceAutocomplete
                        name="from_address"
                        value={fromValue}
                        onValueChange={setFromValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        surface="glass85"
                        placeholder={addrPlaceholder}
                        ariaLabel="Pickup place"
                        kind="all"
                        variant="default"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:truncate placeholder:text-[11px] sm:placeholder:text-xs"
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
                        surface="glass85"
                        placeholder={addrPlaceholder}
                        ariaLabel="Pickup address"
                        fillTransform={shortenPickedAddress}
                        source="address"
                        nearViewer
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:truncate placeholder:text-[10px]"
                      />
                    )}
                  </fieldset>
                  {postMode === "need" ? (
                    <p className="my-1 text-center text-[8px] text-muted">
                      Don&apos;t worry, address information is kept private.
                    </p>
                  ) : null}
                  <fieldset className="flex items-center rounded-lg border border-white/15 px-2 py-1 sm:py-3">
                    {postMode === "give" ? (
                      <PlaceAutocomplete
                        name="to_address"
                        value={toValue}
                        onValueChange={setToValue}
                        required
                        minLength={5}
                        listGapClassName="mt-1"
                        onOpenChange={setDropdownOpen}
                        surface="glass85"
                        placeholder={addrPlaceholder}
                        ariaLabel="Drop-off place"
                        kind="all"
                        variant="default"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:truncate placeholder:text-[11px] sm:placeholder:text-xs"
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
                        surface="glass85"
                        placeholder={addrPlaceholder}
                        ariaLabel="Drop-off address"
                        fillTransform={shortenPickedAddress}
                        source="address"
                        inputClassName="input min-h-[44px] py-2.5 border-0 bg-transparent px-1 text-left text-base placeholder:truncate placeholder:text-[10px]"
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
                  <div
                    ref={dateBoxRef}
                    className="relative flex gap-2"
                    role="group"
                    aria-label="Ride date"
                  >
                    {(
                      ["today", "tomorrow", "custom"] as const
                    ).map((o) => (
                      <button
                        key={o}
                        type="button"
                        onClick={() => {
                          setDateOption(o);
                          // "now" only exists for today — leaving it would
                          // submit an impossible combo.
                          if (o !== "today")
                            setTiming((t) => (t === "asap" ? null : t));
                          if (o === "custom") {
                            // Open the calendar like the time picker;
                            // re-tapping Set Date closes it.
                            setCalCursor(
                              (customDate || calMin).slice(0, 7),
                            );
                            setDateOpen((v) =>
                              dateOption === "custom" ? !v : true,
                            );
                          } else {
                            setDateOpen(false);
                          }
                        }}
                        aria-pressed={dateOption === o}
                        className={`${pill(dateOption === o)} flex min-h-10 flex-1 items-center justify-center sm:min-h-11`}
                      >
                        {o === "today"
                          ? "Today"
                          : o === "tomorrow"
                            ? "Tomorrow"
                            : customDate
                              ? formatMonthDay(customDate)
                              : "Set Date"}
                      </button>
                    ))}
                    {dateOption === "custom" && dateOpen ? (
                      <div
                        role="dialog"
                        aria-label="Pick a date"
                        className="animate-popover-in absolute right-0 top-full z-50 mt-1 w-[280px] max-w-full rounded-xl border border-white/25 bg-app/60 p-3 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl backdrop-saturate-150"
                      >
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            aria-label="Previous month"
                            disabled={calCursor <= calMin.slice(0, 7)}
                            onClick={() => shiftCalMonth(-1)}
                            className="flex size-9 items-center justify-center rounded-lg text-lg leading-none text-muted transition-[transform,background-color,color] duration-150 hover:bg-white/10 hover:text-content active:scale-95 disabled:pointer-events-none disabled:opacity-30"
                          >
                            ‹
                          </button>
                          <p aria-live="polite" className="text-sm font-semibold">
                            {calMonthLabel}
                          </p>
                          <button
                            type="button"
                            aria-label="Next month"
                            onClick={() => shiftCalMonth(1)}
                            className="flex size-9 items-center justify-center rounded-lg text-lg leading-none text-muted transition-[transform,background-color,color] duration-150 hover:bg-white/10 hover:text-content active:scale-95"
                          >
                            ›
                          </button>
                        </div>
                        <div
                          aria-hidden="true"
                          className="mt-1 grid grid-cols-7 text-center text-[10px] text-muted"
                        >
                          {["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"].map(
                            (d) => (
                              <span key={d} className="py-1">
                                {d}
                              </span>
                            ),
                          )}
                        </div>
                        <div className="grid grid-cols-7 gap-1">
                          {Array.from({ length: calFirstDow }).map((_, i) => (
                            <span key={`blank-${i}`} />
                          ))}
                          {Array.from({ length: calDaysInMonth }).map(
                            (_, i) => {
                              const day = i + 1;
                              const iso = `${calY}-${String(calM).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
                              const disabled = iso < calMin;
                              const selected = iso === customDate;
                              return (
                                <button
                                  key={iso}
                                  type="button"
                                  disabled={disabled}
                                  aria-pressed={selected}
                                  aria-label={new Date(
                                    Date.UTC(calY, calM - 1, day),
                                  ).toLocaleDateString("en-US", {
                                    weekday: "long",
                                    month: "long",
                                    day: "numeric",
                                    year: "numeric",
                                    timeZone: "UTC",
                                  })}
                                  onClick={() => {
                                    setCustomDate(iso);
                                    setDateOpen(false);
                                  }}
                                  className={`flex aspect-square items-center justify-center rounded-full text-sm transition-[transform,background-color,color] duration-150 active:scale-95 ${
                                    selected
                                      ? "bg-white font-semibold text-black"
                                      : disabled
                                        ? "text-white/20"
                                        : "text-content hover:bg-white/10"
                                  }`}
                                >
                                  {day}
                                </button>
                              );
                            },
                          )}
                        </div>
                      </div>
                    ) : null}
                  </div>
                  <div className="relative mt-6 sm:mt-12" ref={clockBoxRef}>
                    <div
                      className="flex gap-2"
                      role="group"
                      aria-label="Timing"
                    >
                      {(
                        [
                          ...(dateOption === "today"
                            ? [["asap", "ASAP"] as const]
                            : []),
                          ["anytime", "Anytime"],
                        ] as const
                      ).map(([value, label]) => (
                        <button
                          key={value}
                          type="button"
                          onClick={() => {
                            setTiming(value);
                            setClockOpen(false);
                          }}
                          aria-pressed={timing === value}
                          className={`${pill(timing === value)} flex min-h-10 flex-1 items-center justify-center sm:min-h-11`}
                        >
                          {label}
                        </button>
                      ))}
                      <button
                        key="at"
                        type="button"
                        onClick={() => {
                          if (timing === "at" && clockOpen) {
                            // Re-tap closes without committing the draft.
                            setClockOpen(false);
                            return;
                          }
                          setDraftHour(hour);
                          setDraftMinute(minute);
                          setDraftAmpm(ampm);
                          setTiming("at");
                          setClockOpen(true);
                        }}
                        aria-pressed={timing === "at"}
                        aria-expanded={timing === "at" && clockOpen}
                        className={`${pill(timing === "at")} flex min-h-10 flex-1 items-center justify-center sm:min-h-11`}
                      >
                        {timing === "at" ? displayTime : "Set Time"}
                      </button>
                    </div>
                    {timing === "at" && clockOpen ? (
                      <div className="animate-popover-in absolute right-0 top-full z-50 mt-1.5 flex w-[390px] max-w-full flex-col overflow-hidden rounded-[20px] border border-white/25 bg-app/60 p-[15px] shadow-[0_18px_40px_-12px_rgba(0,0,0,0.7),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-xl backdrop-saturate-150">
                        <div className="flex items-center justify-between">
                          <button
                            type="button"
                            aria-label="Cancel time"
                            onClick={() => setClockOpen(false)}
                            className="flex size-[54px] items-center justify-center rounded-full border border-white/15 bg-white/5 text-white transition-[transform,background-color] duration-150 hover:bg-white/10 active:scale-95"
                          >
                            <ClearIcon size={27} />
                          </button>
                          <p className="text-[22.5px] font-semibold">Set Time</p>
                          <button
                            type="button"
                            aria-label="Confirm time"
                            onClick={() => {
                              setHour(draftHour);
                              setMinute(draftMinute);
                              setAmpm(draftAmpm);
                              setClockOpen(false);
                            }}
                            className="flex size-[54px] items-center justify-center rounded-full bg-white text-black transition-transform duration-150 active:scale-95"
                          >
                            <svg
                              width="30"
                              height="30"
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
                        <div className="relative mt-2 flex h-[162px]">
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-x-0 top-1/2 h-[54px] -translate-y-1/2 rounded-full bg-white/10"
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
                              options={[...opts]}
                              value={current}
                              onPick={set}
                            />
                          ))}
                          <LoopColumn
                            label="AM/PM"
                            loop={false}
                            options={["AM", "PM"]}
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
                    className="rounded-2xl border border-white/15 bg-black/60 px-3 py-2 text-left text-[13px]"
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
                        ·{" "}
                        {dateOption === "today"
                          ? "Today"
                          : dateOption === "tomorrow"
                            ? "Tomorrow"
                            : customDate || "Pick a date"}{" "}
                        ·{" "}
                        {timing === "at"
                          ? displayTime
                          : timing === "asap"
                            ? "ASAP"
                            : "Anytime"}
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
              className={`glass-dark mx-auto mt-3 flex size-11 shrink-0 items-center justify-center rounded-full border border-white/15 p-0 text-muted opacity-85 transition-[transform,color] duration-150 hover:text-content active:scale-95 active:text-white sm:mt-6 ${
                dropdownOpen ||
                  (timing === "at" && clockOpen) ||
                  (dateOption === "custom" && dateOpen)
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
