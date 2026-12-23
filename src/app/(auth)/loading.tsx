import { PageHeaderSkeleton, Skeleton } from "@/components/ui/skeleton";

/**
 * Auth route-loading fallback (login / signup / reset-password). The
 * (auth) layout already renders the brand link above this, so the
 * skeleton mirrors only the page content below it — the shell all
 * three pages share: centered header, subtitle line, unlabeled
 * fields with a submit button, and the footer links.
 */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="flex flex-col gap-6">
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <div aria-hidden="true" className="text-center">
        <Skeleton className="mx-auto h-5 w-56 max-w-full" />
      </div>
      <div aria-hidden="true" className="flex flex-col gap-4">
        <span className="skeleton block h-11 w-full rounded-xl" />
        <span className="skeleton block h-11 w-full rounded-xl" />
        <span className="skeleton block h-11 w-full rounded-xl" />
        <span className="skeleton block h-11 w-full rounded-xl" />
      </div>
      <div aria-hidden="true" className="flex flex-col items-center gap-2">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-5 w-44" />
      </div>
    </div>
  );
}
