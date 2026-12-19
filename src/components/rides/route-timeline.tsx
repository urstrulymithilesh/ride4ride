/**
 * Route timeline: pickup ○, vertical connector, dropoff ○ — with the
 * two addresses stacked on the right. Replaces the old
 * "Pick Up : X / Drop Off : Y" label rows everywhere (feed cards,
 * map pin sheet, post preview) with a single shared visual.
 */
export function RouteTimeline({
  from,
  to,
  title,
  className = "",
  rowGap = "gap-2",
}: {
  from: string;
  to: string;
  title?: string;
  /** Size/color inherit — callers pass text-[..] text-.. as before. */
  className?: string;
  /** Minimum gap between the two address rows. */
  rowGap?: string;
}) {
  return (
    <div title={title} className={`flex gap-2.5 ${className}`}>
      <div
        aria-hidden="true"
        className="flex shrink-0 flex-col items-center pt-[calc(0.6875em-2px)] pb-[calc(0.6875em-2px)]"
      >
        <span className="r4r-route-dot size-1.5 rounded-full border border-white/50" />
        <span className="r4r-route-line w-px flex-1 bg-white/25" />
        <span className="r4r-route-dot r4r-route-dot-late size-1.5 rounded-full border border-white/50" />
      </div>
      <div className={`flex min-w-0 flex-1 flex-col justify-between ${rowGap} py-px leading-snug`}>
        <p className="wrap-anywhere">
          <span className="sr-only">Pickup: </span>
          {from}
        </p>
        <p className="wrap-anywhere">
          <span className="sr-only">Dropoff: </span>
          {to}
        </p>
      </div>
    </div>
  );
}
