"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { RouteTimeline } from "@/components/rides/route-timeline";
import { getRouteDistanceLabel } from "@/app/chat/actions";
import { abbreviateStreet } from "@/lib/utils/format";
import type { RideReveal } from "@/types";

interface Addresses {
  from_address: string;
  to_address: string;
}

/** Display-only formatting for revealed addresses: drop the trailing
 *  country geocoders append (", United States" / ", USA") and shorten
 *  the full state name before the ZIP ("Kentucky 41042" -> "KY 41042").
 *  The stored address is never mutated. */
const STATE_ABBR: Record<string, string> = {
  alabama: "AL", alaska: "AK", arizona: "AZ", arkansas: "AR",
  california: "CA", colorado: "CO", connecticut: "CT", delaware: "DE",
  "district of columbia": "DC", florida: "FL", georgia: "GA", hawaii: "HI",
  idaho: "ID", illinois: "IL", indiana: "IN", iowa: "IA", kansas: "KS",
  kentucky: "KY", louisiana: "LA", maine: "ME", maryland: "MD",
  massachusetts: "MA", michigan: "MI", minnesota: "MN", mississippi: "MS",
  missouri: "MO", montana: "MT", nebraska: "NE", nevada: "NV",
  "new hampshire": "NH", "new jersey": "NJ", "new mexico": "NM",
  "new york": "NY", "north carolina": "NC", "north dakota": "ND",
  ohio: "OH", oklahoma: "OK", oregon: "OR", pennsylvania: "PA",
  "rhode island": "RI", "south carolina": "SC", "south dakota": "SD",
  tennessee: "TN", texas: "TX", utah: "UT", vermont: "VT", virginia: "VA",
  washington: "WA", "west virginia": "WV", wisconsin: "WI", wyoming: "WY",
  "puerto rico": "PR", guam: "GU", "u.s. virgin islands": "VI",
  "american samoa": "AS", "northern mariana islands": "MP",
};

function formatRevealedAddress(address: string): string {
  const noCountry = address
    .replace(/,\s*(United States( of America)?|USA)\s*$/i, "")
    .trim();
  // Abbreviate the street suffix in the first comma segment
  // ("1317 Charleston Court" -> "1317 Charleston Ct"); segments that
  // don't end in a known suffix (units, PO boxes) pass through.
  const comma = noCountry.indexOf(",");
  const streetPart =
    comma === -1 ? noCountry : noCountry.slice(0, comma);
  const rest = comma === -1 ? "" : noCountry.slice(comma);
  const shortStreet = abbreviateStreet(streetPart) ?? streetPart;
  const withStreet = `${shortStreet}${rest}`;
  // State sits right before the ZIP (or at the very end): "..., Florence, Kentucky 41042".
  const formatted = withStreet.replace(
    /,\s*([A-Za-z][A-Za-z .]*?)\s+(\d{5}(?:-\d{4})?)\s*$/,
    (match, stateName: string, zip: string) => {
      const abbr = STATE_ABBR[stateName.trim().toLowerCase()];
      return abbr ? `, ${abbr} ${zip}` : match;
    },
  );
  // Never orphan the ZIP/state: make "City, ST ZIP" one unbreakable
  // unit (non-breaking spaces) so wrapping drops the whole tail to
  // the next line instead of stranding "60563" alone. The space
  // right after the street comma stays breakable — that's the wrap
  // point (street / city-state-zip on separate lines).
  const firstComma = formatted.indexOf(",");
  if (firstComma === -1) return formatted;
  const head = formatted.slice(0, firstComma + 1);
  const tail = formatted.slice(firstComma + 1).trim().replace(/ /g, " ");
  return `${head} ${tail}`;
}

/**
 * Address-reveal handshake for 'get' rides, shown inside the conversation.
 * Reflects the DB state (ride_reveals) and lets each party set ONLY their own
 * agreement. Addresses are shown only once `agreed` is true — and even then
 * they're fetched under RLS, so the UI can't reveal what the DB won't return.
 */
export function RevealPanel({
  rideId,
  viewerId,
  subtitle,
  subtitleUrgent = false,
  distance,
  initialReveal,
  initialAddresses,
}: {
  conversationId: string;
  rideId: string;
  viewerId: string;
  ownerId: string;
  currentUserId: string;
  otherName: string;
  /** Ride summary line ("Today • 5:30 AM") shown as the revealed
   *  pill's third line. */
  subtitle?: string;
  /** ASAP rides: subtitle renders red "AS SOON AS POSSIBLE" (matches
   *  the ride cards). */
  subtitleUrgent?: boolean;
  /** Distance label ("3.5 mi") shown left of the route rail. */
  distance?: string;
  initialReveal: { owner_agreed: boolean; viewer_agreed: boolean } | null;
  initialAddresses: Addresses | null;
  /** Prompt-gate state (unused: no pill renders until revealed). */
  gate?: "pending" | "locked" | null;
}) {
  const supabase = useMemo(() => createClient(), []);

  const [ownerAgreed, setOwnerAgreed] = useState(initialReveal?.owner_agreed ?? false);
  const [viewerAgreed, setViewerAgreed] = useState(initialReveal?.viewer_agreed ?? false);
  const [addresses, setAddresses] = useState<Addresses | null>(initialAddresses);

  const revealed = ownerAgreed && viewerAgreed;

  // Distance fallback for rides with no stored distance_meters: the
  // page couldn't read coordinates pre-reveal (a live flip loads with
  // no label), so once revealed ask the server (RLS-gated) once.
  const [distanceLabel, setDistanceLabel] = useState<string | undefined>(distance);
  const distanceAskedRef = useRef(false);
  useEffect(() => {
    if (!revealed || distanceLabel || distanceAskedRef.current) return;
    distanceAskedRef.current = true;
    let active = true;
    void getRouteDistanceLabel(rideId).then((label) => {
      if (active && label) setDistanceLabel(label);
    });
    return () => {
      active = false;
    };
  }, [revealed, distanceLabel, rideId]);

  function applyReveal(r: Pick<RideReveal, "owner_agreed" | "viewer_agreed">) {
    setOwnerAgreed(r.owner_agreed);
    setViewerAgreed(r.viewer_agreed);
  }

  // Once revealed, make sure we have the addresses (viewer fetches them under
  // RLS the moment they're allowed; owner already had them).
  useEffect(() => {
    if (!revealed || addresses) return;
    let active = true;
    supabase
      .from("ride_locations")
      .select("from_address, to_address")
      .eq("ride_id", rideId)
      .maybeSingle<Addresses>()
      .then(({ data }) => {
        if (active && data) setAddresses(data);
      });
    return () => {
      active = false;
    };
  }, [revealed, addresses, supabase, rideId]);

  // Poll fallback: realtime UPDATE delivery for this table has
  // proven unreliable in the wild, so re-read the flags every 2s —
  // reveal/vanish land within ~2s worst case, instantly when the
  // realtime event does arrive.
  useEffect(() => {
    let cancelled = false;
    const poll = async () => {
      const { data } = await supabase
        .from("ride_reveals")
        .select("owner_agreed, viewer_agreed")
        .eq("ride_id", rideId)
        .eq("viewer_id", viewerId)
        .maybeSingle<{ owner_agreed: boolean; viewer_agreed: boolean }>();
      if (!cancelled && data) applyReveal(data);
    };
    void poll();
    const id = setInterval(() => void poll(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [supabase, rideId, viewerId]);

  // Live handshake updates from the other party.
  useEffect(() => {
    const channel = supabase
      .channel(`reveal:${rideId}:${viewerId}`)
      .on(
        "postgres_changes",
        {
          // No server-side filter: filtered UPDATE/DELETE delivery
          // needs REPLICA IDENTITY FULL (migration 0060); filtering
          // in-handler works regardless. RLS limits rows to ours.
          event: "*",
          schema: "public",
          table: "ride_reveals",
        },
        (payload) => {
          const row = payload.new as RideReveal | undefined;
          if (row && row.ride_id === rideId && row.viewer_id === viewerId) {
            applyReveal(row);
          }
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, rideId, viewerId]);

  // ----- Revealed -----
  if (revealed) {
    return (
      <div className="reveal liquid-glass mx-auto mb-4 w-fit max-w-full rounded-2xl px-4 py-2">
        {subtitle ? (
          <p
            className={`mb-2 text-left text-[14px] font-bold ${
              subtitleUrgent ? "text-danger" : "text-content"
            }`}
          >
            {subtitle}
          </p>
        ) : null}
        {addresses ? (
          <div className="flex items-center gap-2.5">
            {distanceLabel ? (
              <span className="shrink-0 whitespace-nowrap text-[11px] leading-tight text-content">
                {distanceLabel}
              </span>
            ) : null}
            <RouteTimeline
              from={formatRevealedAddress(addresses.from_address)}
              to={formatRevealedAddress(addresses.to_address)}
              rowGap="gap-3"
              className="min-w-0 flex-1 text-[11px] text-muted"
            />
          </div>
        ) : (
          <p className="text-sm text-muted">Loading addresses…</p>
        )}
      </div>
    );
  }

  // Not revealed: render nothing. The route pill appears silently
  // when the owner's prompt triggers auto-reveal (realtime flip).
  return null;
}
