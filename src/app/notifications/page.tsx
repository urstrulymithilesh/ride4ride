import type { Metadata } from "next";
import { requireUser } from "@/lib/auth";
import { PageHeader } from "@/components/ui/page-header";
import { EnableNotifications } from "@/components/notifications/enable-notifications";

export const metadata: Metadata = { title: "Notifications" };

/**
 * Notification preferences: push opt-in for pre-expiry reminders.
 * No dock here — back returns to wherever you came from.
 */
export default async function NotificationPage() {
  await requireUser("/notifications");

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader title="Notifications" backFallback="/" />
      <div className="reveal card mt-4 space-y-4 text-sm leading-6 text-muted">
        <section>
          <h2 className="font-semibold text-content">Expiry reminders</h2>
          <p className="mt-1">
            Get a push on this browser before your posts expire so you can
            repost in time.
          </p>
          <div className="mt-3">
            <EnableNotifications />
          </div>
        </section>
      </div>
    </main>
  );
}
