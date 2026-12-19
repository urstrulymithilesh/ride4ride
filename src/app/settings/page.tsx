import type { Metadata } from "next";
import Link from "next/link";
import { requireUser, getProfile } from "@/lib/auth";
import { PasswordForm, ProfileDetails } from "@/components/profile/profile-details";
import { DeleteAccountForm } from "@/components/profile/delete-account";
import { PageHeader } from "@/components/ui/page-header";
import { formatDob } from "@/lib/utils/format";

export const metadata: Metadata = { title: "Settings" };

export default async function ProfilePage() {
  const user = await requireUser("/settings");
  const profile = await getProfile();

  if (!profile) {
    throw new Error("Couldn't load your profile.");
  }

  return (
    <main className="mx-auto w-full max-w-xl flex-1 px-5 py-4">
      <PageHeader title="Settings" backFallback="/" />

      <ProfileDetails
        displayName={profile.display_name}
        dob={profile.date_of_birth ?? ""}
        dobDisplay={formatDob(profile.date_of_birth)}
        email={user.email ?? ""}
        phone={profile.phone ?? ""}
        gender={profile.gender ?? ""}
      />

      <PasswordForm />

      <section
        aria-label="Delete account"
        className="reveal card mt-3 border-danger/60"
      >
        <h2 className="text-sm font-semibold text-danger">
          Delete account
        </h2>
        <p className="mt-1 text-sm text-muted">
          Permanently removes your profile, posts, chats, and everything
          tied to your account. There is no undo.
        </p>
        <div className="mt-3">
          <DeleteAccountForm />
        </div>
      </section>

      {profile.is_admin ? (
        <nav aria-label="Settings" className="mt-3 flex flex-col gap-2">
          <Link href="/admin" className="btn btn-secondary w-full">
            Admin
          </Link>
        </nav>
      ) : null}
    </main>
  );
}
