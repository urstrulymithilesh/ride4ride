import {
  RideListCardSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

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
        <Skeleton className="h-[73px] w-full rounded-[12px]" />
      </div>
      <ul aria-hidden="true" className="scroll-region flex min-h-0 flex-1 flex-col gap-3 px-4 pt-[calc(105.5px+env(safe-area-inset-top,0px))] pb-[calc(78px+env(safe-area-inset-bottom,0px))]">
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <RideListCardSkeleton />
          </li>
        ))}
      </ul>
    </main>
  );
}
