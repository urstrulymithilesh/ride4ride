"use client";

import { useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { RideListCard } from "@/components/rides/ride-list-card";
import type { RideCardData } from "@/components/rides/ride-card";
import { EmptyState } from "@/components/ui/empty-state";
import { matchesTimeFilter, parseTimeFilter } from "@/lib/time-filter";

/**
 * /rides board list: picture-style cards over a completely black
 * background. Cards expand in place (single-open accordion).
 * Time chips filter instantly client-side from the URL params while
 * the server refetch (same filter) confirms in the background.
 */
export function OfferList({
  rides,
  currentUserId = null,
}: {
  rides: RideCardData[];
  currentUserId?: string | null;
}) {
  // Single-open accordion: expanding one post closes the others.
  const [openId, setOpenId] = useState<string | null>(null);
  const searchParams = useSearchParams();
  const timeFilter = useMemo(
    () => parseTimeFilter(searchParams.get("when"), searchParams.get("time")),
    [searchParams],
  );
  const visible = useMemo(
    () => rides.filter((r) => matchesTimeFilter(r, timeFilter)),
    [rides, timeFilter],
  );
  if (visible.length === 0) {
    return (
      <div className="flex h-full flex-col justify-center">
        <EmptyState className="mt-0 border-0" title="No rides available right now." />
      </div>
    );
  }
  return (
    <ul data-offer-feed className="reveal-list flex flex-col gap-3">
      {visible.map((r) => (
        <li key={r.id}>
          <RideListCard
            ride={r}
            isMine={!!currentUserId && r.owner_id === currentUserId}
            open={openId === r.id}
            onToggle={() =>
              setOpenId((cur) => (cur === r.id ? null : r.id))
            }
          />
        </li>
      ))}
    </ul>
  );
}
