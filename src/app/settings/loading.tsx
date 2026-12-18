import {
  PageHeaderSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

const detailWidths = ["w-12", "w-24", "w-16", "w-24", "w-14"];
const detailValues = ["w-24", "w-20", "w-28", "w-24", "w-16"];

/** Settings route-loading fallback: profile grid, password, danger zone. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <div aria-hidden="true" className="card relative mt-4">
        <span className="skeleton absolute right-3 top-3 block h-11 w-11 rounded-xl" />
        <div className="grid grid-cols-2 gap-3 pr-14 text-sm">
          {detailWidths.map((w, i) => (
            <div key={i}>
              <Skeleton className={`h-5 ${w}`} />
              <Skeleton className={`h-5 ${detailValues[i]}`} />
            </div>
          ))}
        </div>
      </div>
      <div aria-hidden="true" className="card mt-3">
        <Skeleton className="h-5 w-32" />
        <div className="mt-3 flex flex-col gap-3">
          {[0, 1].map((i) => (
            <div key={i} className="flex flex-col gap-1.5">
              <Skeleton className="h-5 w-28" />
              <span className="skeleton block h-11 w-full rounded-xl" />
            </div>
          ))}
          <span className="skeleton block h-11 w-full rounded-xl" />
        </div>
      </div>
      <div aria-hidden="true" className="card mt-6 border-danger/60">
        <Skeleton className="h-[18px] w-28" />
        <Skeleton className="mt-1 h-5 w-3/4" />
        <span className="skeleton mt-3 block h-11 w-36 rounded-xl" />
      </div>
    </main>
  );
}
