"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { RideReveal } from "@/types";

/**
 * Driver's phone line inside the name pill. Hidden until the route
 * reveal flips true (owner's prompt response), then shown in the
 * same realtime moment as the route pill — subscribes to the same
 * ride_reveals updates as RevealPanel.
 */
export function PhoneLine({
  phone,
  rideId,
  viewerId,
  initiallyRevealed,
}: {
  phone: string | null;
  rideId: string;
  viewerId: string;
  initiallyRevealed: boolean;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [show, setShow] = useState(initiallyRevealed);

  // Poll fallback alongside realtime (see RevealPanel): re-read the
  // flags every 2s so show/hide lands even if an UPDATE event drops.
  useEffect(() => {
    if (!phone) return;
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from("ride_reveals")
        .select("owner_agreed, viewer_agreed")
        .eq("ride_id", rideId)
        .eq("viewer_id", viewerId)
        .maybeSingle<{ owner_agreed: boolean; viewer_agreed: boolean }>();
      if (!cancelled) {
        setShow(Boolean(data?.owner_agreed && data?.viewer_agreed));
      }
    };
    void poll();
    const id = setInterval(() => void poll(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [phone, supabase, rideId, viewerId]);

  useEffect(() => {
    if (!phone) return;
    const channel = supabase
      .channel(`phone-reveal:${rideId}:${viewerId}`)
      .on(
        "postgres_changes",
        {
          // No server-side filter (see RevealPanel): filtered
          // UPDATE/DELETE delivery needs REPLICA IDENTITY FULL.
          event: "*",
          schema: "public",
          table: "ride_reveals",
        },
        (payload) => {
          const row = payload.new as RideReveal | undefined;
          if (row && row.ride_id === rideId && row.viewer_id === viewerId) {
            setShow(Boolean(row.owner_agreed && row.viewer_agreed));
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [show, phone, supabase, rideId, viewerId]);

  if (!phone || !show) return null;
  return (
    <span className="text-[11px] font-normal leading-tight text-muted">
      {phone}
    </span>
  );
}
