import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { sanitizeRedirect } from "@/lib/validations/auth";
import { ResetPasswordForm } from "./reset-password-form";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Reset password" };

export default async function ResetPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const { redirectTo: rawRedirect } = await searchParams;
  const redirectTo = sanitizeRedirect(rawRedirect);

  // Already signed in? No reset needed.
  if (await getUser()) redirect(redirectTo);

  return (
    <div className="reveal flex flex-col gap-6">
      <PageHeader title="Reset password" backFallback="/login" />
      <div className="text-center">
        <p className="mt-1 text-sm text-muted">
          Enter the email on your account. If one matches, a reset link is
          on its way — open it, then set a new password in settings.
        </p>
      </div>

      <ResetPasswordForm redirectTo={redirectTo} />

      <p className="text-center text-sm text-muted">
        Remember it?{" "}
        <Link
          href={`/login${rawRedirect ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`}
          className="font-medium text-primary"
        >
          Log in
        </Link>
      </p>
    </div>
  );
}
