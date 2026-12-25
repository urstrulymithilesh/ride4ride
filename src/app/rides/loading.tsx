import { RideListCardSkeleton } from "@/components/ui/skeleton";

/** Ride-available board loading fallback: sticky search skeleton + list cards. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="rides-board inset-x-0 z-10 mx-auto flex w-full max-w-[480px] flex-col"
    >
      <span className="sr-only">Loading…</span>
      <div className="liquid-glass absolute inset-x-0 top-0 z-30 border-x-0 border-t-0 border-b border-hairline px-3 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))] [&::before]:hidden">
        <div aria-hidden="true" className="flex items-stretch">
          <div className="flex shrink-0 flex-col items-center pb-[15px] pt-[15px]">
            <span className="size-1.5 rounded-full border border-white/50" />
            <span className="w-px flex-1 bg-white/25" />
            <span className="size-1.5 rounded-full border border-white/50" />
          </div>
          <div className="ml-2 flex min-w-0 flex-1 flex-col">
            <span className="skeleton block h-9 w-full" />
            <div className="h-[0.5px] bg-white/15" />
            <span className="skeleton block h-9 w-full" />
          </div>
          <span className="skeleton ml-2 block w-9 shrink-0 rounded-[12px]" />
        </div>
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-[calc(105.5px+env(safe-area-inset-top,0px))] z-30 flex gap-2 overflow-x-auto px-4"
      >
        {["w-16", "w-16", "w-24", "w-28", "w-28"].map((w, i) => (
          <span key={i} className={`skeleton block h-9 ${w} shrink-0 rounded-full`} />
        ))}
      </div>
      <ul aria-hidden="true" className="scroll-region flex min-h-0 flex-1 flex-col gap-3 px-4 pt-[calc(153.5px+env(safe-area-inset-top,0px))] pb-[calc(82px+env(safe-area-inset-bottom,0px))]">
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <RideListCardSkeleton />
          </li>
        ))}
      </ul>
    </main>
  );
}
