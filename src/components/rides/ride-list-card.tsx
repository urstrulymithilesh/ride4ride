"use client";

import { useId } from "react";
import { useFormStatus } from "react-dom";
import { startConversation } from "@/app/chat/actions";
import { ChatIcon } from "@/components/places/search-icons";
import { RouteTimeline } from "@/components/rides/route-timeline";
import {
  rideEndpointLabels,
  type RideCardData,
} from "@/components/rides/ride-card";
import { whenLine } from "@/lib/when-line";

/** Circular send button, same as the pin sheet composer's. */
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

/**
 * Compact list card for the /rides board (no map), accordion style:
 * collapsed (default) shows the day/time headline (with the Ride
 * available pill) and the route — tapping anywhere on the card expands a
 * composer prefilled "Hey! I need a ride." (the pin sheet's composer
 * pattern) that starts the 1:1 conversation. Own posts get no
 * composer. Static otherwise — no detail popup (design comes later).
 */
export function RideListCard({
  ride,
  isMine = false,
  open,
  onToggle,
}: {
  ride: RideCardData;
  isMine?: boolean;
  open: boolean;
  onToggle: () => void;
}) {
  const regionId = useId();
  const { fromLabel, toLabel } = rideEndpointLabels(ride);
  return (
    <article
      onClick={onToggle}
      className="liquid-glass cursor-pointer rounded-[12px] px-3.5 py-3 transition-transform duration-150 active:scale-[0.99]"
    >
      <button
        type="button"
        aria-expanded={open}
        aria-controls={regionId}
        className="flex w-full items-start justify-between gap-2 text-left"
      >
        <span className="text-[15px] font-semibold leading-[20px] text-content">
          {whenLine(ride)}
        </span>
        {ride.type === "offer" ? (
          <span className="r4r-pin-label shrink-0">Ride available</span>
        ) : null}
      </button>
      <RouteTimeline
        from={fromLabel}
        to={toLabel}
        title={`${fromLabel} → ${toLabel}`}
        className="mt-2 text-[13px] text-muted"
      />
      <div
        id={regionId}
        className={`grid transition-[grid-template-rows] duration-300 ease-out ${
          open ? "[grid-template-rows:1fr]" : "[grid-template-rows:0fr]"
        }`}
      >
        <div className="min-h-0 overflow-hidden">
          {ride.type === "offer" && isMine ? (
            <p className="mt-3 text-[12px] text-white/85">
              This is your post — share its link so others can message
              you.
            </p>
          ) : ride.type === "offer" ? (
            <form
              action={startConversation}
              onClick={(e) => e.stopPropagation()}
              className="liquid-glass mt-3 flex items-center gap-3 rounded-[20px] py-2 pl-4 pr-2"
            >
              <input type="hidden" name="rideId" value={ride.id} />
              <input
                type="hidden"
                name="body"
                value="Hey! I need a ride."
              />
              <span aria-hidden="true" className="shrink-0 text-white">
                <ChatIcon size={22} />
              </span>
              <p
                aria-label="Message"
                className="min-w-0 flex-1 truncate text-[16px] leading-6 text-white"
              >
                Hey! I need a ride.
              </p>
              <SendButton />
            </form>
          ) : null}
        </div>
      </div>
    </article>
  );
}
