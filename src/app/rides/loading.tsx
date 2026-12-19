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
      className="rides-board inset-x-0 z-10 mx-auto flex w-full max-w-[480px] flex-col bg-black px-3"
    >
      <span className="sr-only">Loading…</span>
      <div className="z-30 -mx-3 flex-none border-b border-hairline bg-black px-3 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <Skeleton className="h-[73px] w-full rounded-[12px]" />
      </div>
      <ul aria-hidden="true" className="scroll-region flex min-h-0 flex-1 flex-col gap-3 pt-3">
        {[0, 1, 2, 3].map((i) => (
          <li key={i}>
            <RideListCardSkeleton />
          </li>
        ))}
      </ul>
    </main>
  );
}
