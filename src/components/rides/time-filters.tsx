"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter } from "next/navigation";

/**
 * Floating time filters for the /rides board, sitting below the
 * search header and above the posts (posts scroll underneath):
 * ASAP | Today | Tomorrow | Select Date | Select Time.
 *
 * ASAP filters by time_mode; a date (Today/Tomorrow/picked) filters
 * by ride_date. The Select Date chip opens a custom panel
 * (scrollable day list with the selected day boxed) instead of the
 * native picker. The Select Time button is greyed out until a date
 * is selected; it opens a two-thumb range slider popup that narrows
 * that day to timed posts inside the chosen range plus flexible
 * (anytime) posts; widening back to the full day clears the time
 * filter. Values travel as
 * ?when=asap | YYYY-MM-DD&time=HH:MM-HH:MM; tapping the active day
 * chip again clears the filter.
 */
function isoDay(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(
    d.getDate(),
  ).padStart(2, "0")}`;
}

function minutesToHHMM(mins: number): string {
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

function minutesToLabel(mins: number): string {
  if (mins >= 1440) return "11:59 PM";
  const h24 = Math.floor(mins / 60);
  const suffix = h24 < 12 ? "AM" : "PM";
  return `${h24 % 12 || 12}:${String(mins % 60).padStart(2, "0")} ${suffix}`;
}

const DAY_END_MINS = 1440; // 12:00 AM (midnight), the slider's last tick

function parseTimeRange(v: string): { start: number; end: number } {
  const one = (s: string): number | null => {
    if (s === "24:00") return 1440;
    const m = s.match(/^([01]\d|2[0-3]):([0-5]\d)$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const range = v.match(/^(\d{2}:\d{2})-(\d{2}:\d{2})$/);
  if (range) {
    const start = one(range[1]);
    const end = one(range[2]);
    if (start !== null && end !== null && start <= end)
      return { start, end };
    return { start: 0, end: DAY_END_MINS };
  }
  const single = one(v);
  if (single !== null) return { start: single, end: DAY_END_MINS };
  return { start: 0, end: DAY_END_MINS };
}

export function TimeFilters({
  value,
  timeValue,
  variant = "board",
  onSelectDay,
  onRangeChange,
  onCommitRange,
}: {
  value: string;
  timeValue: string;
  /** "board": floating row under the /rides search header, panels
   *  open downward. "drawer": row centered on the home dock's drawer
   *  sheet above the pill, panels open upward over the map. */
  variant?: "board" | "drawer";
  /** Controlled mode (rides board): the parent owns filter state and
   *  filters already-loaded posts instantly; callbacks replace URL
   *  navigation. Absent = URL-driven (drawer). */
  onSelectDay?: (next: string) => void;
  onRangeChange?: (next: { start: number; end: number } | null) => void;
  onCommitRange?: (next: { start: number; end: number } | null) => void;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const controlled = onSelectDay !== undefined;
  const [dateOpen, setDateOpen] = useState(false);
  const dateChipRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const openTimerRef = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(openTimerRef.current), []);
  const panelRef = useRef<HTMLDivElement>(null);
  const [timeOpen, setTimeOpen] = useState(false);
  const timeButtonRef = useRef<HTMLButtonElement>(null);
  const timePanelRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  // Persistent scrollbar strip for the date list (site thin-scrollbar
  // look: 4px, white/40 thumb, trackless) — rendered explicitly so it
  // shows on touch devices too, where native overlay scrollbars hide.
  const [thumb, setThumb] = useState<{ h: number; top: number } | null>(
    null,
  );
  const measureThumb = useCallback(() => {
    const el = listRef.current;
    if (!el) return;
    const { scrollHeight, clientHeight, scrollTop } = el;
    if (scrollHeight <= clientHeight) {
      setThumb(null);
      return;
    }
    const h = Math.max(24, (clientHeight * clientHeight) / scrollHeight);
    const top =
      (scrollTop / (scrollHeight - clientHeight)) * (clientHeight - h);
    setThumb({ h, top });
  }, []);
  useLayoutEffect(() => {
    if (!dateOpen) return;
    // Drawer list runs bottom-to-top (earliest date anchored at the
    // bottom by the chip): open scrolled to the very bottom, then
    // measure the thumb there.
    if (variant === "drawer" && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight;
    }
    measureThumb();
  }, [dateOpen, measureThumb, variant]);

  // Center the panel on the Select Date chip (measured after layout,
  // clamped inside the host width: the board on /rides, the dock
  // wrapper in the drawer variant).
  useLayoutEffect(() => {
    if (!dateOpen) return;
    const panel = panelRef.current;
    const chip = dateChipRef.current;
    const host =
      panel?.offsetParent?.getBoundingClientRect() ??
      document.querySelector(".rides-board")?.getBoundingClientRect();
    if (!panel || !chip || !host) return;
    const chipRect = chip.getBoundingClientRect();
    const desired =
      chipRect.left + chipRect.width / 2 - host.left - panel.offsetWidth / 2;
    const maxLeft = Math.max(16, host.width - panel.offsetWidth - 16);
    panel.style.left = `${Math.max(16, Math.min(desired, maxLeft))}px`;
  }, [dateOpen]);

  // Optimistic filter value: taps highlight instantly while the
  // URL/server round-trip is in flight; cleared when the prop
  // catches up (render-time adjustment pattern).
  const [optimisticWhen, setOptimisticWhen] = useState<string | undefined>(
    undefined,
  );
  const [prevValue, setPrevValue] = useState(value);
  if (value !== prevValue) {
    setPrevValue(value);
    setOptimisticWhen(undefined);
  }
  const effectiveValue = controlled ? value : (optimisticWhen ?? value);
  // Drag override: while sliding (and until the committed prop lands)
  // the thumbs follow the finger instead of snapping back.
  const [dragRange, setDragRange] = useState<{
    start: number;
    end: number;
  } | null>(null);
  const [prevTimeValue, setPrevTimeValue] = useState(timeValue);
  if (timeValue !== prevTimeValue) {
    setPrevTimeValue(timeValue);
    setDragRange(null);
  }
  const range = controlled
    ? parseTimeRange(timeValue)
    : (dragRange ?? parseTimeRange(timeValue));
  const rangeActive = range.start !== 0 || range.end !== DAY_END_MINS;

  const { today, tomorrow, days } = useMemo(() => {
    const base = new Date();
    base.setHours(0, 0, 0, 0);
    const at = (offset: number) => {
      const d = new Date(base);
      d.setDate(d.getDate() + offset);
      return d;
    };
    // Today/Tomorrow have their own chips, so the panel list starts
    // the day after tomorrow (30 selectable days from there).
    const list = Array.from({ length: 30 }, (_, i) => {
      const d = at(i + 2);
      return {
        value: isoDay(d),
        label: d.toLocaleDateString("en-US", {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
      };
    });
    return { today: isoDay(at(0)), tomorrow: isoDay(at(1)), days: list };
  }, []);
  // Drawer variant reads bottom-to-top: earliest date anchored at the
  // bottom by the chip, later dates above it (normal flow, reversed
  // DOM order — column-reverse containers break touch scrolling in
  // Blink, normal flow does not).
  const orderedDays = variant === "drawer" ? [...days].reverse() : days;

  const dateSelected = /^\d{4}-\d{2}-\d{2}$/.test(effectiveValue);
  const customDate =
    dateSelected && effectiveValue !== today && effectiveValue !== tomorrow
      ? effectiveValue
      : "";
  const dateChipLabel = customDate
    ? new Date(`${customDate}T12:00:00`).toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
      })
    : "Select Date";

  const pushParams = (mutate: (qs: URLSearchParams) => void) => {
    const qs = new URLSearchParams(window.location.search);
    mutate(qs);
    const s = qs.toString();
    router.push(s ? `${pathname}?${s}` : pathname, { scroll: false });
  };

  const selectDay = (chipValue: string) => {
    const next = chipValue === effectiveValue ? "" : chipValue;
    if (controlled) {
      onSelectDay?.(next);
      return;
    }
    setOptimisticWhen(next);
    pushParams((qs) => {
      if (!next) {
        qs.delete("when");
        qs.delete("time");
      } else {
        qs.set("when", next);
        // ASAP posts have no time-of-day: the slider does not apply.
        if (next === "asap") qs.delete("time");
      }
    });
  };

  const updateRange = (next: { start: number; end: number }) => {
    if (controlled) onRangeChange?.(next);
    else setDragRange(next);
  };

  const commitRange = (next: { start: number; end: number }) => {
    if (controlled) {
      onCommitRange?.(
        next.start === 0 && next.end === DAY_END_MINS ? null : next,
      );
      return;
    }
    pushParams((qs) => {
      // Carry the effective date explicitly: the URL may not have
      // caught up with an optimistic day tap yet, and a bare ?time=
      // without ?when= is ignored by the feed.
      if (dateSelected) qs.set("when", effectiveValue);
      if (next.start === 0 && next.end === DAY_END_MINS) qs.delete("time");
      else
        qs.set(
          "time",
          `${minutesToHHMM(next.start)}-${minutesToHHMM(next.end)}`,
        );
    });
  };

  const dayChip = (chipValue: string, label: string, index: number) => {
    const active = chipValue === effectiveValue;
    return (
      <button
        key={chipValue}
        type="button"
        aria-pressed={active}
        onClick={() => selectDay(chipValue)}
        style={
          variant === "drawer"
            ? { animationDelay: `${index * 55}ms` }
            : undefined
        }
        className={
          active
            ? `h-9 shrink-0 rounded-full bg-white px-3.5 text-[13px] font-semibold text-black ${variant === "drawer" ? "shadow-none r4r-chip-flow" : "shadow-[0_6px_18px_rgba(0,0,0,0.25)]"} transition-[transform,background-color,color] duration-150 active:scale-[0.97]`
            : `${variant === "drawer" ? "glass-dark border border-white/15 opacity-90 shadow-none r4r-chip-flow" : "liquid-glass"} h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold text-white/85 transition-[transform,background-color,color] duration-150 active:scale-[0.97]`
        }
      >
        {label}
      </button>
    );
  };

  return (
    <>
      <div
        ref={rowRef}
        role="group"
        aria-label="Time filters"
        className={
          variant === "drawer"
            ? "no-scrollbar absolute inset-x-0 bottom-[85px] z-30 flex h-9 items-center gap-2 overflow-x-auto overflow-y-hidden touch-pan-x overscroll-contain px-3"
            : "no-scrollbar absolute inset-x-0 top-[calc(105.5px+env(safe-area-inset-top,0px))] z-30 flex items-center gap-2 overflow-x-auto overscroll-contain px-4"
        }
      >
        {dayChip("asap", "ASAP", 0)}
        {dayChip(today, "Today", 1)}
        {dayChip(tomorrow, "Tomorrow", 2)}

        <button
          ref={dateChipRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={dateOpen}
          onClick={() => {
            // Tapping the selected-date chip again deselects it
            // (like the day chips); otherwise toggle the panel,
            // anchored below this chip.
            if (customDate) {
              if (controlled) {
                onSelectDay?.("");
              } else {
                setOptimisticWhen("");
                pushParams((qs) => {
                  qs.delete("when");
                  qs.delete("time");
                });
              }
              setDateOpen(false);
              setTimeOpen(false);
            } else if (dateOpen) {
              window.clearTimeout(openTimerRef.current);
              setDateOpen(false);
            } else {
              setTimeOpen(false);
              // Scroll the chip to the row's left edge first, then
              // open the panel under it once it lands.
              const row = rowRef.current;
              const chip = dateChipRef.current;
              if (row && chip) {
                row.scrollTo({
                  // Drawer: center the chip so its upward panel can
                  // center on it unclamped. Board: hug the left edge.
                  left:
                    variant === "drawer"
                      ? Math.max(
                          0,
                          chip.offsetLeft + chip.offsetWidth / 2 - row.clientWidth / 2,
                        )
                      : Math.max(0, chip.offsetLeft - 16),
                  behavior: "smooth",
                });
                openTimerRef.current = window.setTimeout(
                  () => setDateOpen(true),
                  320,
                );
              } else {
                setDateOpen(true);
              }
            }
          }}
          style={
            variant === "drawer" ? { animationDelay: "165ms" } : undefined
          }
          className={`flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold transition-[transform,background-color,color] duration-150 active:scale-[0.97] ${
            customDate
              ? `bg-white text-black ${variant === "drawer" ? "shadow-none" : "shadow-[0_6px_18px_rgba(0,0,0,0.25)]"}`
              : variant === "drawer"
                ? "glass-dark border border-white/15 text-white/85 opacity-90 shadow-none"
                : "liquid-glass text-white/85"
          } ${variant === "drawer" ? "r4r-chip-flow" : ""}`}
        >
          {dateChipLabel}
        </button>

        {/* Select Time: greyed out until a date (Today/Tomorrow/picked
            from the panel) is selected; opens the slider popup. */}
        <button
          ref={timeButtonRef}
          type="button"
          aria-haspopup="dialog"
          aria-expanded={timeOpen}
          disabled={!dateSelected}
          onClick={() => {
            // Tapping again with a time selected deselects it (like
            // the day chips); otherwise toggle the slider popup.
            if (rangeActive) {
              if (controlled) {
                onCommitRange?.(null);
              } else {
                setDragRange({ start: 0, end: DAY_END_MINS });
                pushParams((qs) => qs.delete("time"));
              }
              setTimeOpen(false);
            } else {
              setDateOpen(false);
              if (timeOpen) {
                setTimeOpen(false);
              } else {
                // Scroll this button to the row's left edge first
                // (pushing the other buttons left), then open the
                // slider popup under it once it lands.
                const row = rowRef.current;
                const chip = timeButtonRef.current;
                if (row && chip) {
                  row.scrollTo({
                    left: Math.max(0, chip.offsetLeft - 16),
                    behavior: "smooth",
                  });
                  openTimerRef.current = window.setTimeout(
                    () => setTimeOpen(true),
                    320,
                  );
                } else {
                  setTimeOpen(true);
                }
              }
            }
          }}
          style={
            variant === "drawer" ? { animationDelay: "220ms" } : undefined
          }
          className={`flex h-9 shrink-0 items-center rounded-full px-3.5 text-[13px] font-semibold transition-[transform,background-color,color,opacity] duration-150 active:scale-[0.97] disabled:cursor-not-allowed ${
            rangeActive
              ? `bg-white text-black ${variant === "drawer" ? "shadow-none" : "shadow-[0_6px_18px_rgba(0,0,0,0.25)]"}`
              : variant === "drawer"
                ? "glass-dark border border-white/15 text-white/85 shadow-none"
                : "liquid-glass text-white/85"
          } ${dateSelected ? (variant === "drawer" ? "opacity-90" : "") : "opacity-40"}${variant === "drawer" ? " r4r-chip-flow" : ""}`}
        >
          {rangeActive
            ? `${minutesToLabel(range.start)} - ${minutesToLabel(range.end)}`
            : "Select Time"}
        </button>
      </div>

      {timeOpen ? (
        <>
          <button
            type="button"
            aria-label="Close time picker"
            tabIndex={-1}
            onClick={() => setTimeOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-transparent"
          />
          <div
            ref={timePanelRef}
            role="dialog"
            aria-label="Pick a time"
            className={`${variant === "drawer" ? "glass-dark border border-white/15 opacity-90" : "liquid-glass"} absolute inset-x-4 ${variant === "drawer" ? "z-[60]" : "z-40"} rounded-[18px] p-4 ${
              variant === "drawer"
                ? "bottom-[133px]"
                : "top-[calc(149.5px+env(safe-area-inset-top,0px))]"
            }`}
          >
            <p className="py-1 text-center text-[20px] font-semibold leading-[24px] text-white">
              {`${minutesToLabel(range.start)} - ${minutesToLabel(range.end)}`}
            </p>
            <div className="relative mt-2 h-6">
              <div
                aria-hidden="true"
                className="absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-white/15"
              />
              <div
                aria-hidden="true"
                className="absolute top-1/2 h-1.5 -translate-y-1/2 rounded-full bg-white"
                style={{
                  left: `${(range.start / DAY_END_MINS) * 100}%`,
                  width: `${((range.end - range.start) / DAY_END_MINS) * 100}%`,
                }}
              />
              <input
                type="range"
                aria-label="Time from"
                min={0}
                max={DAY_END_MINS}
                step={60}
                value={range.start}
                onChange={(e) =>
                  updateRange({
                    start: Math.min(Number(e.target.value), range.end),
                    end: range.end,
                  })
                }
                onPointerUp={(e) => {
                  const v = Math.min(
                    Number(e.currentTarget.value),
                    range.end,
                  );
                  commitRange({ start: v, end: range.end });
                }}
                onBlur={(e) => {
                  const v = Math.min(
                    Number(e.currentTarget.value),
                    range.end,
                  );
                  commitRange({ start: v, end: range.end });
                }}
                className="dual-range absolute inset-0 h-full w-full"
              />
              <input
                type="range"
                aria-label="Time to"
                min={0}
                max={DAY_END_MINS}
                step={60}
                value={range.end}
                onChange={(e) =>
                  updateRange({
                    start: range.start,
                    end: Math.max(Number(e.target.value), range.start),
                  })
                }
                onPointerUp={(e) => {
                  const v = Math.max(
                    Number(e.currentTarget.value),
                    range.start,
                  );
                  commitRange({ start: range.start, end: v });
                }}
                onBlur={(e) => {
                  const v = Math.max(
                    Number(e.currentTarget.value),
                    range.start,
                  );
                  commitRange({ start: range.start, end: v });
                }}
                className="dual-range absolute inset-0 h-full w-full"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (controlled) {
                  onCommitRange?.(null);
                } else {
                  setDragRange({ start: 0, end: DAY_END_MINS });
                  pushParams((qs) => qs.delete("time"));
                }
                setTimeOpen(false);
              }}
              className="mt-3 w-full py-2 text-center text-[14px] font-semibold text-danger transition-transform duration-150 active:scale-[0.97]"
            >
              Clear
            </button>
          </div>
        </>
      ) : null}

      {dateOpen ? (
        <>
          <button
            type="button"
            aria-label="Close date picker"
            tabIndex={-1}
            onClick={() => setDateOpen(false)}
            className="fixed inset-0 z-30 cursor-default bg-transparent"
          />
          <div
            ref={panelRef}
            role="dialog"
            aria-label="Pick a date"
            style={{ left: 16 }}
            className={`${variant === "drawer" ? "glass-dark border border-white/15 opacity-90" : "liquid-glass"} absolute ${variant === "drawer" ? "z-[60]" : "z-40"} w-fit max-w-[calc(100vw-32px)] rounded-[18px] p-2.5 ${
              variant === "drawer"
                ? "bottom-[133px]"
                : "top-[calc(149.5px+env(safe-area-inset-top,0px))]"
            }`}
          >
            <div
              ref={listRef}
              onScroll={measureThumb}
              className="no-scrollbar max-h-[min(300px,45dvh)] overflow-y-auto overscroll-contain"
            >
              {orderedDays.map((d) => {
                const selected = d.value === effectiveValue;
                return (
                  <button
                    key={d.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      selectDay(d.value);
                      setDateOpen(false);
                    }}
                    className={`mb-1 block w-full whitespace-nowrap rounded-[12px] border px-3.5 py-2 text-left text-[14px] leading-[20px] transition-colors duration-150 ${
                      selected
                        ? "border-white/40 font-semibold text-white"
                        : "border-transparent text-white/85 hover:bg-white/5 hover:text-white"
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
            {thumb ? (
              <div
                aria-hidden="true"
                className="absolute bottom-2.5 right-[5px] top-2.5 w-1"
              >
                <span
                  className="absolute left-0 w-full rounded-full bg-white/10"
                  style={{ height: thumb.h, top: thumb.top }}
                />
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </>
  );
}
