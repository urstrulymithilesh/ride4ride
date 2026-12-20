import Link from "next/link";
import type { ReactNode } from "react";

/**
 * Single empty / error state used site-wide.
 * Dashed hairline card, centered muted copy, optional action.
 * `tone="danger"` is for load failures (solid danger border);
 * default is the neutral empty-board style.
 */
export function EmptyState({
  title,
  body,
  action,
  tone = "neutral",
  className,
}: {
  title: string;
  body?: string;
  action?: ReactNode;
  tone?: "neutral" | "danger";
  /** Replaces the default top margin (e.g. "mt-0" when a parent
   *  centers the card itself). */
  className?: string;
}) {
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={
        tone === "danger"
          ? `reveal card ${className ?? "mt-4"} border-danger bg-transparent p-8 text-center`
          : `reveal card ${className ?? "mt-16"} bg-transparent p-8 text-center`
      }
    >
      <p className="text-sm font-semibold text-content">{title}</p>
      {body ? <p className="mt-1 text-sm text-muted">{body}</p> : null}
      {action ? <div className="mt-3 text-sm font-medium text-primary">{action}</div> : null}
    </div>
  );
}

export function EmptyStateLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <Link href={href} className="inline-block text-sm font-medium text-primary">
      {children}
    </Link>
  );
}
