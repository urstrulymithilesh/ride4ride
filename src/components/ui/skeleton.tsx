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
          <Skeleton className="h-[17px] w-16" />
        </div>
        <span className="block h-11 w-11 shrink-0" />
      </div>
    );
  }
  return (
    <div aria-hidden="true" className="flex items-center gap-3">
      <span aria-hidden="true" className="skeleton block h-11 w-11" />
      <div className="flex flex-1 justify-center">
        <Skeleton className="h-[17px] w-24" />
      </div>
      <span className="block h-11 w-11 shrink-0" />
    </div>
  );
}

/**
 * Mirrors RideCard: name (13px/20px line), time (11px/14px), FitHeadline
 * (26px, mt-1.5), RouteTimeline at 13px (rail padding centers each dot
 * on its 18px address line: 7px + 3px dot radius = 10px ≈ line center).
 * The conditional airport line and note box are omitted, as on a
 * typical card.
 */
export function RideCardSkeleton() {
  return (
    <article aria-hidden="true" className="card px-4 pb-3 pt-3">
      <Skeleton className="h-[20px] w-24" />
      <Skeleton className="mt-0.5 h-[14px] w-16" />
      <Skeleton className="mt-1.5 h-[26px] w-3/4" />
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
 * Mirrors a chat inbox row: name + time row (14px/20px name), route line,
 * preview line (13px), and the always-present → affordance on the right.
 * No unread badge — that only exists when unread > 0, so showing one
 * unconditionally would invent unread mail.
 */
export function ChatRowSkeleton() {
  return (
    <div
      aria-hidden="true"
      className="card flex min-h-11 items-center justify-between gap-3 !p-3"
    >
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-2">
          <Skeleton className="h-[20px] w-1/3" />
          <Skeleton className="h-[11px] w-10 shrink-0" />
        </div>
        <Skeleton className="mt-0.5 h-4 w-1/2" />
        <Skeleton className="mt-0.5 h-4 w-2/3" />
      </div>
      <Skeleton className="h-3 w-3 shrink-0" />
    </div>
  );
}

/**
 * Mirrors the chat thread page: bordered header block (centered name,
 * right-aligned route line), the safety toggle row, day label, bubbles
 * (max-w-[80%], px-3 py-2, single-line ≈53px incl. the time row), and
 * the segmented composer (attach button, textarea, Send).
 */
export function ChatThreadSkeleton() {
  return (
    <div aria-hidden="true" className="flex flex-1 flex-col">
      <div className="border-b border-hairline pb-3">
        <PageHeaderSkeleton />
        <Skeleton className="ml-auto mt-1 h-4 w-44" />
      </div>
      <div className="mt-2 flex min-h-11 items-center">
        <Skeleton className="h-3 w-10" />
      </div>
      <div className="flex-1 space-y-3 py-4">
        <div className="pb-1 pt-2">
          <Skeleton className="mx-auto h-[13px] w-16" />
        </div>
        <div className="flex justify-start">
          <Skeleton className="h-[53px] w-[55%] max-w-[80%] rounded-2xl" />
        </div>
        <div className="flex justify-end">
          <Skeleton className="h-[53px] w-1/2 max-w-[80%] rounded-2xl" />
        </div>
        <div className="flex justify-start">
          <Skeleton className="h-[53px] w-2/5 max-w-[80%] rounded-2xl" />
        </div>
      </div>
      <div className="border-t border-hairline pt-3">
        <div className="flex items-end gap-2 pb-2">
          <span aria-hidden="true" className="skeleton block h-11 w-11 shrink-0 rounded-xl" />
          <span aria-hidden="true" className="skeleton block h-11 min-w-0 flex-1 rounded-xl" />
          <span aria-hidden="true" className="skeleton block h-11 w-16 shrink-0 rounded-xl" />
        </div>
      </div>
    </div>
  );
}

/**
 * Pin sheet body while the ride fetch is in flight: the route timeline
 * at 12px (rail padding centers each dot on its ~17px address line).
 * No composer — during loading the real sheet shows only the card;
 * the message bar appears below it once loaded.
 */
export function PinSheetBodySkeleton() {
  return (
    <div aria-hidden="true" className="mt-3 flex gap-2.5 text-[12px]">
      <div className="flex shrink-0 flex-col items-center pb-[6px] pt-[6px]">
        <span className="size-1.5 rounded-full border border-white/50" />
        <span className="w-px flex-1 bg-white/25" />
        <span className="size-1.5 rounded-full border border-white/50" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2 py-px">
        <Skeleton className="h-[17px] w-2/3" />
        <Skeleton className="h-[17px] w-1/2" />
      </div>
    </div>
  );
}
