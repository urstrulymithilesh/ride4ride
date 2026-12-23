import { Skeleton } from "@/components/ui/skeleton";

// Label widths mirror the real rows (26px type): My posts, Notifications,
// Help carry the chevron; Log out does not.
const rowWidths = ["w-[104px]", "w-[176px]", "w-[52px]", "w-[92px]"];

/** Account route-loading fallback: left header + gear seat, identity
 *  row (60px avatar, name/age line, joined line), divider, menu rows. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="flex items-center gap-3">
        <div className="flex flex-1">
          <Skeleton className="h-[17px] w-16" />
        </div>
        <span className="skeleton block h-11 w-11 shrink-0 rounded-xl" />
      </div>
      <div aria-hidden="true" className="mt-4 flex items-center gap-4">
        <span className="skeleton block size-[60px] shrink-0 rounded-full" />
        <div className="min-w-0 flex-1">
          <Skeleton className="h-7 w-48 max-w-full" />
          <Skeleton className="mt-0.5 h-[18px] w-28" />
        </div>
      </div>
      <div aria-hidden="true" className="mt-4 h-px bg-hairline" />
      <div aria-hidden="true" className="mt-4 flex flex-col gap-1">
        {rowWidths.map((w, i) => (
          <div
            key={i}
            className="-mx-3 flex min-h-14 items-center justify-between rounded-xl px-3"
          >
            <Skeleton className={`h-8 ${w}`} />
            {i < 3 ? <Skeleton className="h-[18px] w-[18px] shrink-0" /> : null}
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-8 flex flex-col items-start gap-1.5">
        <Skeleton className="h-4 w-[104px]" />
        <Skeleton className="h-4 w-[44px]" />
        <Skeleton className="h-4 w-[104px]" />
      </div>
    </main>
  );
}
