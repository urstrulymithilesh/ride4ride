import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "About" };

export default function AboutPage() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader title="About" backFallback="/" />
      <div className="reveal">
        <p className="mt-4 text-sm leading-relaxed text-muted">
          ride4ride is a free board for sharing rides. Offer a ride
          you&apos;re already taking, or find one going your way.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Browsing is open to everyone. Only log in when you&apos;re ready to
          connect — your exact addresses stay private until both sides agree
          to share them.
        </p>
      </div>
    </main>
  );
}
