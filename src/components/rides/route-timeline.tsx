import type { ReactNode } from "react";

/**
 * Keep "City, ST ZIP" together: the trailing city/state(/zip) becomes
 * one unbreakable unit, so a line wrap can only break BEFORE the
 * city — never leaving the state abbreviation or ZIP orphaned alone
 * on the next line. Handles comma labels ("Royal Saint George Dr,
 * Naperville, IL 60563") and bullet labels ("Main St • Riverside, CA").
 */
function withCityTail(label: string): ReactNode {
  const commaParts = label.split(", ");
  if (commaParts.length >= 3) {
    const head = commaParts.slice(0, -2).join(", ");
    const tail = commaParts.slice(-2).join(", ");
    return (
      <>
        {head}, <span className="whitespace-nowrap">{tail}</span>
      </>
    );
  }
  if (commaParts.length === 2) {
    const bulletIdx = commaParts[0].lastIndexOf(" • ");
    if (bulletIdx >= 0) {
      const head = commaParts[0].slice(0, bulletIdx + 3);
      const tail = `${commaParts[0].slice(bulletIdx + 3)}, ${commaParts[1]}`;
      return (
        <>
          {head}
          <span className="whitespace-nowrap">{tail}</span>
        </>
      );
    }
  }
  return label;
}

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
  rowGap = "gap-3",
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
          {withCityTail(from)}
        </p>
        <p className="wrap-anywhere">
          <span className="sr-only">Dropoff: </span>
          {withCityTail(to)}
        </p>
      </div>
    </div>
  );
}
