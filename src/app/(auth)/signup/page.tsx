import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getUser } from "@/lib/auth";
import { sanitizeRedirect } from "@/lib/validations/auth";
import { SignUpForm } from "./sign-up-form";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = { title: "Sign up" };

export default async function SignUpPage({
  searchParams,
}: {
  searchParams: Promise<{ redirectTo?: string }>;
}) {
  const { redirectTo: rawRedirect } = await searchParams;
  const redirectTo = sanitizeRedirect(rawRedirect);

  if (await getUser()) redirect(redirectTo);

  return (
    <div className="reveal flex flex-col gap-6">
      <PageHeader title="Create your account" backFallback="/" />
      <div className="text-center">
        <p className="mt-1 text-sm text-muted">
          Join the community to offer and get rides.
        </p>
      </div>

      <SignUpForm redirectTo={redirectTo} />

      <p className="text-center text-sm text-muted">
        Already have an account?{" "}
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
