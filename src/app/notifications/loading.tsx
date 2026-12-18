import {
  PageHeaderSkeleton,
  Skeleton,
} from "@/components/ui/skeleton";

/** Notifications route-loading fallback: centered header + prefs card. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <div aria-hidden="true" className="card mt-4 space-y-4 p-5">
        <div>
          <Skeleton className="h-6 w-36" />
          <Skeleton className="mt-1 h-6 w-full" />
          <Skeleton className="h-6 w-3/4" />
          <span className="skeleton mt-3 block h-11 w-36 rounded-xl" />
        </div>
      </div>
    </main>
  );
}
