import { ChatThreadSkeleton } from "@/components/ui/skeleton";

/** Chat thread route-loading fallback: header, bubbles, composer. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="flex w-full flex-1 flex-col px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <ChatThreadSkeleton />
    </main>
  );
}
