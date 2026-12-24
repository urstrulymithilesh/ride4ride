import { RouteTimeline } from "@/components/rides/route-timeline";
import {
  rideEndpointLabels,
  type RideCardData,
} from "@/components/rides/ride-card";
import { whenLine } from "@/lib/when-line";

/**
 * Compact list card for the /rides board (no map): day/time
 * headline ("Today · 6.50 am") over the shared route timeline.
 * Static for now — no detail popup (design comes later).
 */
export function RideListCard({ ride }: { ride: RideCardData }) {
  const { fromLabel, toLabel } = rideEndpointLabels(ride);
  return (
    <article className="liquid-glass rounded-[12px] px-3.5 py-3">
      <div className="flex items-start justify-between gap-2">
        <p className="text-[15px] font-semibold leading-[20px] text-content">
          {ride.time_mode === "asap" ? (
            <span className="text-danger">AS SOON AS POSSIBLE</span>
          ) : (
            whenLine(ride)
          )}
        </p>
        {ride.type === "offer" ? (
          <span className="r4r-pin-label shrink-0">Ride available</span>
        ) : null}
      </div>
      <RouteTimeline
        from={fromLabel}
        to={toLabel}
        title={`${fromLabel} → ${toLabel}`}
        className="mt-2 text-[13px] text-muted"
      />
    </article>
  );
}
