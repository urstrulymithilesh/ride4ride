"use client";

import { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { setRevealAgreement } from "@/app/chat/actions";
import { RouteTimeline } from "@/components/rides/route-timeline";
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
  return withStreet.replace(
    /,\s*([A-Za-z][A-Za-z .]*?)\s+(\d{5}(?:-\d{4})?)\s*$/,
    (match, stateName: string, zip: string) => {
      const abbr = STATE_ABBR[stateName.trim().toLowerCase()];
      return abbr ? `, ${abbr} ${zip}` : match;
    },
  );
}

/**
 * Address-reveal handshake for 'get' rides, shown inside the conversation.
 * Reflects the DB state (ride_reveals) and lets each party set ONLY their own
 * agreement. Addresses are shown only once `agreed` is true — and even then
 * they're fetched under RLS, so the UI can't reveal what the DB won't return.
 */
export function RevealPanel({
  conversationId,
  rideId,
  viewerId,
  ownerId,
  currentUserId,
  otherName,
  subtitle,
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
  /** Distance label ("3.5 mi") shown left of the route rail. */
  distance?: string;
  initialReveal: { owner_agreed: boolean; viewer_agreed: boolean } | null;
  initialAddresses: Addresses | null;
}) {
  const supabase = useMemo(() => createClient(), []);
  const iAmOwner = currentUserId === ownerId;

  const [ownerAgreed, setOwnerAgreed] = useState(initialReveal?.owner_agreed ?? false);
  const [viewerAgreed, setViewerAgreed] = useState(initialReveal?.viewer_agreed ?? false);
  const [addresses, setAddresses] = useState<Addresses | null>(initialAddresses);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revealed = ownerAgreed && viewerAgreed;
  const myAgreed = iAmOwner ? ownerAgreed : viewerAgreed;
  const theirAgreed = iAmOwner ? viewerAgreed : ownerAgreed;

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

  // Live handshake updates from the other party.
  useEffect(() => {
    const channel = supabase
      .channel(`reveal:${rideId}:${viewerId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "ride_reveals",
          filter: `ride_id=eq.${rideId}`,
        },
        (payload) => {
          const row = payload.new as RideReveal | undefined;
          if (row && row.viewer_id === viewerId) applyReveal(row);
        },
      )
      .subscribe();
    return () => {
      supabase.removeChannel(channel);
    };
  }, [supabase, rideId, viewerId]);

  async function setAgreement(agree: boolean) {
    setBusy(true);
    setError(null);
    const res = await setRevealAgreement(conversationId, agree);
    if (res.error) setError(res.error);
    else if (res.reveal) applyReveal(res.reveal);
    setBusy(false);
  }

  // ----- Revealed -----
  if (revealed) {
    return (
      <div className="liquid-glass mb-4 rounded-2xl p-2">
        {addresses ? (
          <div className="flex items-center gap-2.5">
            {distance ? (
              <span className="shrink-0 whitespace-nowrap text-[11px] leading-tight text-content">
                {distance}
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
        {subtitle ? (
          <p className="mt-2 text-center text-[11px] font-bold text-content">{subtitle}</p>
        ) : null}
      </div>
    );
  }

  // ----- Not yet revealed -----
  return (
    <div className="liquid-glass mb-4 rounded-2xl p-4">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold text-content">
          Addresses hidden until both agree
        </p>
      </div>

      <p className="mt-1 text-sm text-muted">
        {theirAgreed
          ? `${otherName} agreed to reveal addresses. Confirm to share both exact addresses.`
          : myAgreed
            ? `Waiting for ${otherName} to confirm.`
            : "When you both agree, the full pickup and drop-off addresses become visible to the two of you only."}
      </p>

      <div className="mt-3 rounded-xl border border-hairline bg-app p-3 text-xs text-muted">
        <p className="font-medium text-content">Before you share addresses, stay safe:</p>
        <ul className="mt-1 list-disc space-y-0.5 pl-4">
          <li>Meet in a public place first — don&apos;t go straight to a home.</li>
          <li>Tell a friend your plans and who you&apos;re meeting.</li>
          <li>Only reveal once you&apos;re comfortable proceeding.</li>
          <li>Report anything that feels off — you can block this person anytime.</li>
        </ul>
      </div>

      {error ? (
        <p className="mt-2 text-xs text-danger" role="alert">
          {error}
        </p>
      ) : null}

      <div className="mt-3 flex gap-2">
        {!myAgreed ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => setAgreement(true)}
            className="btn btn-success w-full"
          >
            {theirAgreed
              ? "Confirm & reveal"
              : iAmOwner
                ? "Agree to share my addresses"
                : "Request to reveal addresses"}
          </button>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => setAgreement(false)}
            className="btn btn-secondary w-full"
          >
            Cancel my request
          </button>
        )}
      </div>
    </div>
  );
}
