import { PageHeaderSkeleton, Skeleton } from "@/components/ui/skeleton";

/** Global route-loading fallback (shown during navigation to dynamic
 *  pages without their own segment skeleton). */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <div aria-hidden="true" className="card mt-4 space-y-3 p-5">
        <Skeleton className="h-4 w-2/5" />
        <Skeleton className="h-3 w-4/5" />
        <Skeleton className="h-3 w-3/5" />
        <Skeleton className="mt-4 h-11 w-full rounded-xl" />
      </div>
    </main>
  );
}
