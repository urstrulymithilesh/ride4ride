import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { sanitizeRedirect } from "@/lib/validations/auth";
import { SignInForm } from "./sign-in-form";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Log in" };

export default async function SignInPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string; error?: string }>;
}) {
  const { redirectTo: rawRedirect, error } = await searchParams;
  const redirectTo = sanitizeRedirect(rawRedirect);

  // Already signed in? Skip the form.
  if (await getUser()) redirect(redirectTo);

  const initialError =
    error === "confirmation_failed"
      ? "That confirmation link is invalid or has expired. Try signing in."
      : undefined;

  return (
    <div className="reveal flex flex-col gap-6">
      <PageHeader title="Welcome back" backFallback="/" />
      <div className="text-center">
        <p className="mt-1 text-sm text-muted">
          Log in to post, message, and view ride details.
        </p>
      </div>

      <SignInForm redirectTo={redirectTo} initialError={initialError} />

      <p className="text-center text-sm">
        <Link
          href={`/reset-password${rawRedirect ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`}
          className="font-medium text-muted hover:text-content"
        >
          Forgot password?
        </Link>
      </p>

      <p className="text-center text-sm text-muted">
        New here?{" "}
        <Link
          href={`/signup${rawRedirect ? `?redirectTo=${encodeURIComponent(redirectTo)}` : ""}`}
          className="font-medium text-primary"
        >
          Create an account
        </Link>
      </p>
    </div>
  );
}
