import {
  ChatRowSkeleton,
  PageHeaderSkeleton,
} from "@/components/ui/skeleton";

/** Chat inbox route-loading fallback: left header + conversation rows. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="w-full flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <PageHeaderSkeleton align="left" />
      <div
        aria-hidden="true"
        className="mt-3 flex items-center gap-1 rounded-2xl border border-hairline bg-app p-1"
      >
        <span className="skeleton block h-10 min-w-0 flex-1 rounded-xl" />
        <span className="skeleton block h-10 min-w-0 flex-1 rounded-xl" />
      </div>
      <ul className="mt-4 flex flex-col gap-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <li key={i}>
            <ChatRowSkeleton />
          </li>
        ))}
      </ul>
    </main>
  );
}
