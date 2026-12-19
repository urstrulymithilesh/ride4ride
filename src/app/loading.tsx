import { PageHeaderSkeleton, Skeleton } from "@/components/ui/skeleton";

/** Global route-loading fallback (shown during navigation to dynamic
 *  pages without their own segment skeleton). Mirrors the common
 *  content-page shell: centered header + a p-5 text card whose lines
 *  sit on the text-sm/leading-6 rhythm those pages use. */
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
        <Skeleton className="h-6 w-2/5" />
        <Skeleton className="h-6 w-full" />
        <Skeleton className="h-6 w-4/5" />
        <Skeleton className="h-6 w-3/5" />
      </div>
    </main>
  );
}
