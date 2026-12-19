import {
  PageHeaderSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

/** Admin reports route-loading fallback: header, count line, report cards. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <div aria-hidden="true" className="mb-4 mt-1">
        <Skeleton className="h-5 w-32" />
      </div>
      <ul aria-hidden="true" className="space-y-3">
        {[0, 1, 2].map((i) => (
          <li key={i} className="card">
            <div className="flex flex-wrap items-center gap-2">
              <Skeleton className="h-5 w-16 rounded-full" />
              <Skeleton className="h-5 w-20 rounded-full" />
              <Skeleton className="h-5 w-14 rounded-full" />
              <Skeleton className="h-4 w-20" />
            </div>
            <Skeleton className="mt-2 h-5 w-48" />
            <Skeleton className="mt-2 h-5 w-64 max-w-full" />
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
              <span className="skeleton block h-11 w-32 rounded-xl" />
              <span className="skeleton block h-11 w-28 rounded-xl" />
              <span className="skeleton ml-auto block h-11 w-28 rounded-xl" />
              <span className="skeleton block h-11 w-14 rounded-xl" />
            </div>
          </li>
        ))}
      </ul>
    </main>
  );
}
