import Link from "next/link";
import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import { requireUser } from "@/lib/auth";
import { signOut } from "@/app/(auth)/actions";
import {
  formatAge,
  formatJoined,
} from "@/lib/utils/format";
import { ChangeLocationButton } from "@/components/location/change-location";
import { Avatar } from "@/components/profile/avatar";
import { PageHeader } from "@/components/ui/page-header";
import { ChevronRightIcon } from "@/components/places/search-icons";
import { IconLink, SettingsGearIcon } from "@/components/ui/icon-button";
import type { Profile } from "@/types";

export const metadata: Metadata = { title: "Account" };

// Color is per-row (NavRow/links: text-content; Log out: text-danger),
// so the shared geometry carries no text color of its own.
const rowClass =
  "-mx-3 flex min-h-14 w-full items-center justify-between rounded-xl px-3 text-[26px] font-medium transition-colors hover:bg-white/10";

/** Navigating menu row: label left, chevron right. Actions (Log out,
 *  Change location) use `rowClass` bare — they don't navigate. */
function NavRow({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className={`${rowClass} text-content`}>
      <span>{label}</span>
      <span aria-hidden="true" className="text-faint">
        <ChevronRightIcon size={18} />
      </span>
    </Link>
  );
}

/**
 * Your account at ride4ride.com/account. The dock renders here too
 * (profile slot active; the layout's bottom padding clears it) —
 * left-aligned header
 * with the settings gear top-right, and the menu rows below cover the
 * destinations the dock doesn't have (My posts, Notifications, Help,
 * Log out).
 */
export default async function AccountPage() {
  const viewer = await requireUser("/account");

  const supabase = await createClient();
  const { data: profile } = await supabase
    .from("profiles")
    .select(
      "id, display_name, date_of_birth, gender, created_at",
    )
    .eq("id", viewer.id)
    .maybeSingle<
      Pick<
        Profile,
        "id" | "display_name" | "date_of_birth" | "gender" | "created_at"
      >
    >();

  if (!profile) {
    throw new Error("Couldn't load your profile.");
  }

  const age = formatAge(profile.date_of_birth);
  const joined = formatJoined(profile.created_at);

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader
        title="Account"
        align="left"
        rightSlot={
          <IconLink href="/settings" label="Settings" liquid>
            <SettingsGearIcon />
          </IconLink>
        }
      />

      <div className="reveal mt-4 flex items-center gap-4">
        <Avatar gender={profile.gender} size={60} alt={profile.display_name} />
        <div className="min-w-0 flex-1">
          <p className="flex items-baseline text-[24px] font-semibold leading-[1.15] text-content">
            <span className="truncate">{profile.display_name}</span>
            {age !== null ? (
              <span className="shrink-0 text-[16px] font-medium text-muted">
                , {age}
              </span>
            ) : null}
          </p>
          {joined ? (
            <p className="mt-0.5 text-[13px] text-muted">Joined {joined}</p>
          ) : null}
        </div>
      </div>

      <div aria-hidden="true" className="mt-4 h-px bg-hairline" />

      <nav aria-label="Account" className="reveal-list mt-4 flex flex-col gap-1">
        <NavRow href="/posts" label="My posts" />
        <NavRow href="/notifications" label="Notifications" />
        <NavRow href="/help" label="Help" />
        <form action={signOut}>
          <button type="submit" className={`${rowClass} text-danger`}>
            Log out
          </button>
        </form>
        {/* Dev-only: the drawer that used to host this is unwired from
            the dock, so manual location override lives here in dev. */}
        {process.env.NODE_ENV !== "production" ? (
          <ChangeLocationButton className={`${rowClass} text-left text-content`} />
        ) : null}
      </nav>

      <footer className="mt-8">
        <nav
          aria-label="Legal"
          className="flex flex-col items-start gap-1.5 text-[11px] text-muted"
        >
          <Link href="/privacy-terms" className="underline underline-offset-4 hover:text-content">
            Privacy & Terms
          </Link>
          <Link href="/about" className="underline underline-offset-4 hover:text-content">
            About
          </Link>
          <Link
            href="/dev"
            className="underline underline-offset-4 hover:text-content"
          >
            Developer info
          </Link>
        </nav>
      </footer>
    </main>
  );
}
