import { RouteTimeline } from "@/components/rides/route-timeline";
import {
  rideEndpointLabels,
  type RideCardData,
} from "@/components/rides/ride-card";
import { whenLine } from "@/lib/when-line";

/**
 * Compact list card for the /rides board (no map): "Ride Available ·
 * Today · 6.50 am" headline over the shared route timeline, matching
 * the pin sheet's header colors (offer = content white, get = success
 * green). Static for now — no detail popup (design comes later).
 */
export function RideListCard({ ride }: { ride: RideCardData }) {
  const { fromLabel, toLabel } = rideEndpointLabels(ride);
  return (
    <article className="rounded-[12px] border border-white/15 bg-black px-3.5 py-3">
      <p className="text-[15px] font-semibold leading-[20px] text-content">
        <span className={ride.type === "get" ? "text-success" : undefined}>
          {ride.type === "get" ? "Need Ride" : "Ride Available"}
        </span>{" "}
        · {whenLine(ride)}
      </p>
      <RouteTimeline
        from={fromLabel}
        to={toLabel}
        title={`${fromLabel} → ${toLabel}`}
        className="mt-2 text-[13px] text-muted"
      />
    </article>
  );
}
