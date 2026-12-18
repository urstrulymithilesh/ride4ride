import {
  PageHeaderSkeleton,
  RideCardSkeleton,
} from "@/components/ui/skeleton";

/** My posts route-loading fallback: header + ride-card skeletons. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton />
      <ul className="mt-4 flex flex-col gap-3 pb-8">
        {[0, 1, 2].map((i) => (
          <li key={i}>
            <RideCardSkeleton />
          </li>
        ))}
      </ul>
    </main>
  );
}
