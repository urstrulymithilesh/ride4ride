import { RideListCard } from "@/components/rides/ride-list-card";
import type { RideCardData } from "@/components/rides/ride-card";

/**
 * /rides board list: picture-style cards over a completely black
 * background. Cards are static for now — no detail popup (the hail
 * map's pin sheet is a separate surface and stays).
 */
export function OfferList({ rides }: { rides: RideCardData[] }) {
  return (
    <ul data-offer-feed className="reveal-list flex flex-col gap-3 pt-3">
      {rides.map((r) => (
        <li key={r.id}>
          <RideListCard ride={r} />
        </li>
      ))}
    </ul>
  );
}
