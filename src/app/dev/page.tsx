import type { Metadata } from "next";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Developer info" };

/**
 * Who builds Ride4Ride. Short by design — contact details live here so
 * the profile footer stays one line.
 */
export default function DeveloperInfoPage() {
  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader title="Developer info" backFallback="/" />
      <div className="reveal card mt-4 space-y-4 text-sm leading-6 text-muted">
        <section>
          <p>
            Ride4Ride is designed, built, and maintained by an independent
            developer.
          </p>
        </section>
        <section>
          <h2 className="font-semibold text-content">Contact</h2>
          <p className="mt-1">
            Email{" "}
            <a
              href="mailto:admin@ride4ride.com"
              className="font-medium text-primary"
            >
              admin@ride4ride.com
            </a>{" "}
            for anything about the app.
          </p>
        </section>
      </div>
    </main>
  );
}
