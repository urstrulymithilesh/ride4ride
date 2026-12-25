"use client";

import { useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { startConversation } from "@/app/chat/actions";
import { ChatIcon } from "@/components/places/search-icons";
import { RouteTimeline } from "@/components/rides/route-timeline";
import { PinSheetBodySkeleton } from "@/components/ui/skeleton";
import { abbreviateStreet, formatMiles } from "@/lib/utils/format";
import { whenLine } from "@/lib/when-line";
import { parseRouteLabelPrefix } from "@/lib/route-label";

interface PinRide {
  id: string;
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
  /** True when the viewer posted this ride. Server-derived (see
   *  /api/rides/[id]) so no owner identity ever reaches the client. */
  is_mine: boolean;
}

/** Submit button with an honest pending state. On success the server
 *  action redirects into the new chat (this sheet unmounts); if the
 *  form is still here, the send did not go through — so there is no
 *  optimistic "Message sent" state, which would only ever show on
 *  failure. */
function SendButton() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      aria-label={pending ? "Sending" : "Send message"}
      className="flex size-10 shrink-0 items-center justify-center rounded-full bg-white text-black transition-transform duration-150 active:scale-95 disabled:opacity-60"
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M4 12h15" />
        <path d="m13 6 6 6-6 6" />
      </svg>
    </button>
  );
}

/** Street + city + state when the poster gave a street, else city + state. */
function endLabel(street: string | null, city: string, state: string): string {
  const place = [city, state].filter(Boolean).join(", ");
  return street ? `${abbreviateStreet(street) ?? street}, ${place}` : place;
}

/** Prefilled composer copy, flipped by post type. */
function openerFor(type: string): string {
  return type === "get"
    ? "Do you still need ride?"
    : "Do you still offer a ride?";
}

/**
 * Pin sheet: 360-wide glass card (same fill/radius/opacity as the dock)
 * that pops right below the framed pin — the pin always lands at screen
 * center-x, y=128, so this fixed spot is directly under it. Header
 * (kind · day · time) and street-level route, with a pill composer
 * below it carrying the opener copy into the 1:1 conversation.
 */
export function PinSheet({
  id,
  top,
  initialRide,
}: {
  id: string;
  /** CSS top offset override. The hail map frames pins at y=128 (136
   *  default); the /rides list passes its header bottom instead, so
   *  the sheet sits directly under the divider, no floating gap. */
  top?: string;
  /** Payload data from the feed query (hail map pins carry it), so the
   *  sheet renders instantly with no fetch. The API fetch below is
   *  only the fallback when this is absent or for another ride. */
  initialRide?: PinRide;
}) {
  const [ride, setRide] = useState<PinRide | null>(() =>
    initialRide && initialRide.id === id ? initialRide : null,
  );
  const [failed, setFailed] = useState(false);
  const [cardW] = useState(360);

  const hasInitial = Boolean(initialRide && initialRide.id === id);
  useEffect(() => {
    // Payload data already on hand — render instantly, no fetch.
    if (hasInitial) return;
    let live = true;
    fetch(`/api/rides/${id}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!live) return;
        if (data?.ride) {
          setRide(data.ride as PinRide);
        } else setFailed(true);
      })
      .catch(() => {
        if (live) setFailed(true);
      });
    return () => {
      live = false;
    };
  }, [id, hasInitial]);

  const parsedLabel = ride ? parseRouteLabelPrefix(ride.description) : null;
  const distanceLabel = ride ? formatMiles(ride.distance_meters) : null;

  return (
    <div
      data-pin-sheet
      style={top ? { top } : undefined}
      className={`pointer-events-none fixed inset-x-0 z-[var(--z-chrome)] mx-auto flex w-full max-w-[480px] justify-center px-3 ${top ? "" : "top-[136px]"}`}
    >
      <div
        style={{ width: cardW }}
        className="flex max-w-[calc(100vw-24px)] flex-col gap-[2px]"
      >
      <div
        role="dialog"
        aria-label={ride ? "Ride details" : "Loading ride"}
        data-sheet-card
        className="glass-dark pointer-events-auto max-h-[240px] w-full overflow-y-auto rounded-[10px] px-3 pt-3 pb-[12px] opacity-90"
      >
        {!ride && !failed ? (
          <>
            <span className="sr-only" role="status">
              Loading…
            </span>
            <PinSheetBodySkeleton />
          </>
        ) : null}
        {failed ? (
          <p className="mt-8 text-center text-xs text-muted">
            Couldn&apos;t load this ride.
          </p>
        ) : null}
        {ride ? (
          <div key={ride.id} className="reveal px-2">
            <div className="flex items-center gap-2">
              <p className="min-w-0 flex-1 text-[15px] font-semibold text-content">
                {ride.type === "get" ? (
                  ride.time_mode === "asap" ? (
                    <span className="text-danger">AS SOON AS POSSIBLE</span>
                  ) : (
                    whenLine(ride)
                  )
                ) : (
                  <>
                    Ride Available ·{" "}
                    {ride.time_mode === "asap" ? (
                      <span className="text-danger">AS SOON AS POSSIBLE</span>
                    ) : (
                      whenLine(ride)
                    )}
                  </>
                )}
              </p>
            </div>
            <div className="mt-2 flex gap-4">
              {distanceLabel ? (
                <span className="flex shrink-0 items-center text-[12px] leading-[17px] text-muted">
                  {distanceLabel}
                </span>
              ) : null}
              <RouteTimeline
                from={
                  parsedLabel?.from ??
                  endLabel(ride.from_street, ride.from_city, ride.from_state)
                }
                to={
                  parsedLabel?.to ??
                  endLabel(ride.to_street, ride.to_city, ride.to_state)
                }
                title={`${parsedLabel?.from ?? endLabel(ride.from_street, ride.from_city, ride.from_state)} → ${parsedLabel?.to ?? endLabel(ride.to_street, ride.to_city, ride.to_state)}`}
                rowGap="gap-4"
                className="min-w-0 flex-1 text-[12px] text-muted"
              />
            </div>
          </div>
        ) : null}
        {ride && !ride.is_mine ? (
          <form
            action={startConversation}
            className="reveal liquid-glass pointer-events-auto mt-6 flex items-center gap-3 rounded-[20px] py-2 pl-4 pr-2"
          >
          <input type="hidden" name="rideId" value={ride.id} />
          <input type="hidden" name="body" value={openerFor(ride.type)} />
          <span aria-hidden="true" className="shrink-0 text-white">
            <ChatIcon size={22} />
          </span>
          <p
            aria-label="Message"
            className="min-w-0 flex-1 truncate text-[16px] leading-6 text-white"
          >
            {openerFor(ride.type)}
          </p>
          <SendButton />
          </form>
        ) : null}
      </div>
      </div>
    </div>
  );
}
