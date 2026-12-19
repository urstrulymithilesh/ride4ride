import { ChatThreadSkeleton } from "@/components/ui/skeleton";

/** Chat thread route-loading fallback: header, bubbles, composer. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="fixed inset-y-0 left-1/2 z-30 flex w-full max-w-[480px] -translate-x-1/2 flex-col overflow-hidden bg-app px-5 pt-4"
    >
      <span className="sr-only">Loading…</span>
      <ChatThreadSkeleton />
    </main>
  );
}
