import { Skeleton } from "@/components/ui/skeleton";

const rows = [
  { bar: "w-36" },
  { bar: "w-48" },
  { bar: "w-16" },
  { bar: "w-28" },
];

/** Account route-loading fallback: left header + settings square,
 *  60px avatar with name/joined, divider, min-h-14 menu rows. */
export default function Loading() {
  return (
    <main
      role="status"
      aria-live="polite"
      className="mx-auto w-full max-w-xl flex-1 px-5 py-4"
    >
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true" className="flex items-center gap-3">
        <div className="flex flex-1">
          <Skeleton className="h-[17px] w-20" />
        </div>
        <span className="skeleton block h-11 w-11 shrink-0 rounded-xl" />
      </div>
      <div aria-hidden="true" className="mt-4 flex items-start gap-4">
        <span className="skeleton block size-[60px] shrink-0 rounded-full" />
        <div className="min-w-0 flex-1 pt-0.5">
          <Skeleton className="h-[29px] w-44" />
          <Skeleton className="mt-0.5 h-4 w-24" />
        </div>
      </div>
      <div aria-hidden="true" className="mt-4 h-px bg-white/10" />
      <div aria-hidden="true" className="mt-4 flex flex-col gap-1">
        {rows.map((r, i) => (
          <div key={i} className="flex min-h-14 items-center">
            <Skeleton className={`h-[26px] ${r.bar}`} />
          </div>
        ))}
      </div>
      <div aria-hidden="true" className="mt-8 flex justify-center px-4 pb-28">
        <Skeleton className="h-[11px] w-56" />
      </div>
    </main>
  );
}
