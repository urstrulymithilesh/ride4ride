import type { ReactNode } from "react";
import { BackButton } from "@/components/ui/back-button";

/**
 * Single page header used site-wide.
 * Centered 17px semibold title, optional back button on the left,
 * optional action on the right. Set `align="left"` only for top-level
 * tabs (Chats, Account) that have no back affordance.
 */
export function PageHeader({
  title,
  backFallback,
  circledBack = false,
  rightSlot,
  align = "center",
}: {
  title: ReactNode;
  backFallback?: string;
  circledBack?: boolean;
  rightSlot?: ReactNode;
  align?: "center" | "left";
}) {
  if (align === "left") {
    return (
      <div className="flex items-center gap-3">
        <h1 className="flex-1 text-left text-[17px] font-semibold text-content">
          {title}
        </h1>
        {rightSlot ?? <span aria-hidden="true" className="block h-11 w-11 shrink-0" />}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-3">
      {backFallback ? (
        <BackButton fallback={backFallback} circled={circledBack} />
      ) : (
        <span aria-hidden="true" className="block h-11 w-11 shrink-0" />
      )}
      <h1 className="flex-1 truncate text-center text-[17px] font-semibold text-content">
        {title}
      </h1>
      {rightSlot ?? <span aria-hidden="true" className="block h-11 w-11 shrink-0" />}
    </div>
  );
}
