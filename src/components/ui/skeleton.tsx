/**
 * Skeleton loader blocks (see `.skeleton` in globals.css for the shimmer
 * sweep). Every composite mirrors its real surface's structure and line
 * boxes exactly — same paddings, gaps, line heights and conditional
 * chrome — so the placeholder never misrepresents the content (no fake
 * back buttons, unread badges, or invented composer segments). All
 * decorative: wrappers carry aria-hidden, and loading surfaces add
 * their own sr-only status text.
 */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div aria-hidden="true" className={`skeleton rounded ${className}`} />;
}

/**
 * USA silhouette for the home map's loading states, derived from the
 * SimpleMaps U.S. outline (free for commercial/personal use; all 51
 * state paths merged into one opaque silhouette in
 * public/usa-skeleton.svg). Rendered as a masked `.skeleton` — the
 * exact same fill, sweep band, and 1.6s linear loop as every other
 * skeleton block on the site, clipped to the map shape. The
 * reduced-motion block in globals.css freezes the sweep. Callers
 * size it identically — w-[min(84vw,400px)] — at every loading stage
 * (route fallback, map overlay, location gate) so it stays put and
 * never jumps between stages.
 */
export function UsaMapSkeleton({ className = "" }: { className?: string }) {
  const mask = {
    WebkitMaskImage: 'url("/usa-skeleton.svg")',
    maskImage: 'url("/usa-skeleton.svg")',
    WebkitMaskSize: "100% 100%",
    maskSize: "100% 100%",
    WebkitMaskRepeat: "no-repeat",
    maskRepeat: "no-repeat",
    WebkitMaskPosition: "center",
    maskPosition: "center",
  } as const;
  return (
    <div
      aria-hidden="true"
      style={mask}
      className={`skeleton aspect-[1000/589] max-w-full ${className}`}
    />
  );
}

/**
 * Mirrors PageHeader: square 44px back slot + centered 17px title, or
 * (align="left") a left title with NO back slot, just the right spacer.
 */
export function PageHeaderSkeleton({
  align = "center",
}: {
  align?: "center" | "left";
}) {
  if (align === "left") {
    return (
      <div aria-hidden="true" className="flex items-center gap-3">
        <div className="flex flex-1">
          <span className="inline-flex rounded-full border border-hairline px-3.5 py-[2px]">
            <Skeleton className="h-6 w-12" />
          </span>
        </div>
        <span className="block h-11 w-11 shrink-0" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex items-center gap-3">
      <span aria-hidden="true" className="skeleton block h-11 w-11 shrink-0 rounded-xl" />
      <div className="flex flex-1 justify-center">
        <Skeleton className="h-[17px] w-24" />
      </div>
      <span className="block h-11 w-11 shrink-0" />
    </div>
  );
}

/**
 * Mirrors RideCard: name (13px/20px line), time (11px/14px), FitHeadline
 * (26px text at leading-tight ≈ 32px line box, mt-1.5), RouteTimeline
 * wrapper (mt-1.5, 13px; rail padding centers each dot on its ~18px
 * address line: 7px + 3px dot radius = 10px ≈ line center). The
 * conditional airport line and note box are omitted, as on a
 * typical card.
 */
export function RideCardSkeleton() {
  return (
    <article aria-hidden="true" className="card px-4 pb-3 pt-3">
      <Skeleton className="h-[20px] w-24" />
      <Skeleton className="mt-0.5 h-[14px] w-16" />
      <Skeleton className="mt-1.5 h-[32px] w-3/4" />
      <div className="mt-1.5 flex gap-2.5 text-[13px]">
        <div className="flex shrink-0 flex-col items-center pb-[7px] pt-[7px]">
          <span className="size-1.5 rounded-full border border-white/50" />
          <span className="w-px flex-1 bg-white/25" />
          <span className="size-1.5 rounded-full border border-white/50" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-px">
          <Skeleton className="h-[18px] w-2/3" />
          <Skeleton className="h-[18px] w-1/2" />
        </div>
      </div>
    </article>
  );
}

/**
 * Mirrors the /rides list card: 15px headline over the route timeline
 * at 13px (rail padding centers each dot on its ~18px address line).
 */
export function RideListCardSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="liquid-glass rounded-[12px] px-3.5 py-3"
    >
      <div className="flex items-start justify-between gap-2">
        <Skeleton className="h-[20px] w-1/2" />
        <Skeleton className="h-[23px] w-[92px] shrink-0 rounded-full" />
      </div>
      <div className="mt-2 flex gap-2.5 text-[13px]">
        <div className="flex shrink-0 flex-col items-center pb-[7px] pt-[7px]">
          <span className="size-1.5 rounded-full border border-white/50" />
          <span className="w-px flex-1 bg-white/25" />
          <span className="size-1.5 rounded-full border border-white/50" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-px">
          <Skeleton className="h-[18px] w-2/3" />
          <Skeleton className="h-[18px] w-1/2" />
        </div>
      </div>
    </div>
  );
}

/**
 * Pin-sheet body while the ride fetch is in flight, rendered inside
 * the real glass card shell: 15px semibold header line (≈20px box)
 * over the route timeline at 12px (rail padding centers each dot on
 * its ~17px leading-snug address line), plus a composer-height
 * reservation at the bottom (mt-6, h-14) so the card doesn't jump
 * when the composer lands inside it. Own posts have no composer —
 * there the reservation simply collapses on reveal.
 */
export function PinSheetBodySkeleton() {
  return (
    <div aria-hidden="true">
      <div className="px-2">
        <Skeleton className="h-[20px] w-28" />
        <div className="mt-2 flex gap-2.5 text-[12px]">
        <span className="skeleton block h-[17px] w-[52px] shrink-0 self-center rounded" />
        <div className="flex shrink-0 flex-col items-center pb-[6px] pt-[6px]">
          <span className="size-1.5 rounded-full border border-white/50" />
          <span className="w-px flex-1 bg-white/25" />
          <span className="size-1.5 rounded-full border border-white/50" />
        </div>
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4 py-px">
          <Skeleton className="h-[17px] w-2/3" />
          <Skeleton className="h-[17px] w-1/2" />
        </div>
      </div>
      </div>
      <div className="liquid-glass mt-6 h-14 rounded-[20px]" />
    </div>
  );
}

/**
 * Mirrors a chat inbox row (chat-list.tsx): the other person's role
 * glyph (hail/car) leads, then the card with 44px avatar, name row,
 * one preview line, and the time at the right. No unread badge —
 * that only exists when unread > 0, so showing one would invent
 * unread mail.
 */
export function ChatRowSkeleton() {
  return (
    <div aria-hidden="true" className="flex min-w-0 items-center gap-3">
      <span className="skeleton block h-5 w-4 shrink-0 rounded" />
      <div className="card flex min-h-11 flex-1 items-center gap-1.5 !p-3">
        <span className="skeleton block size-11 shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-[20px] w-1/3" />
          <Skeleton className="mt-0.5 h-4 w-2/3" />
        </div>
        <Skeleton className="h-4 w-10 shrink-0" />
      </div>
    </div>
  );
}

/**
 * Mirrors the chat thread: pinned header (round back seat, centered
 * name pill with subtitle line, round safety seat), day label,
 * bubbles (px-3 py-2 single text line ≈40px; timestamps float
 * outside the bubble, reactions too), and the floating liquid-glass
 * composer pill (attach circle, field, send circle) at the bottom.
 */
export function ChatThreadSkeleton() {
  return (
    <div aria-hidden="true" className="flex min-h-0 flex-1 flex-col">
      <div className="pb-3">
        <div className="flex items-center gap-3">
          <span className="skeleton block h-11 w-11 shrink-0 rounded-full" />
          <div className="flex flex-1 justify-center">
            <span className="flex flex-col items-center gap-0.5 rounded-full border border-hairline bg-app px-3.5 py-1.5">
              <Skeleton className="h-[17px] w-24" />
              <Skeleton className="h-[11px] w-16" />
            </span>
          </div>
          <span className="skeleton block h-11 w-11 shrink-0 rounded-full" />
        </div>
      </div>
      <div className="flex-1 space-y-3 py-4">
        <div className="pb-1 pt-2">
          <Skeleton className="mx-auto h-4 w-16" />
        </div>
        <div className="flex justify-start">
          <Skeleton className="h-10 w-[55%] max-w-[80%] rounded-2xl" />
        </div>
        <div className="flex justify-end">
          <Skeleton className="h-10 w-1/2 max-w-[80%] rounded-2xl" />
        </div>
        <div className="flex justify-start">
          <Skeleton className="h-10 w-2/5 max-w-[80%] rounded-2xl" />
        </div>
      </div>
      <div className="safe-bottom px-[4px] pt-3">
        <div className="liquid-glass mb-2 flex items-center gap-1 rounded-[20px] p-1.5">
          <span className="skeleton block size-10 shrink-0 rounded-full" />
          <span className="skeleton block h-10 min-w-0 flex-1 rounded-full" />
          <span className="skeleton block size-10 shrink-0 rounded-full" />
        </div>
      </div>
    </div>
  );
}

