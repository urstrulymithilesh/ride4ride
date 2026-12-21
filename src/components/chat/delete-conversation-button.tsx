"use client";

import { useState } from "react";

/**
 * Two delete choices with a two-tap confirm each (first tap arms,
 * second submits; no native confirm()). "Delete for me" hides the
 * chat for the caller only; "Delete for both" deletes the whole
 * conversation. Avoids native confirm() dialogs, which look
 * foreign next to the rest of the UI.
 */
export function DeleteConversationButton({
  conversationId,
  action,
  actionForMe,
}: {
  conversationId: string;
  /** Delete for both participants (destructive, removes images). */
  action: (formData: FormData) => Promise<void>;
  /** Hide for the caller only. */
  actionForMe: (formData: FormData) => Promise<void>;
}) {
  const [armed, setArmed] = useState<"me" | "both" | null>(null);

  const options = [
    { id: "me" as const, label: "Delete for me", submit: actionForMe },
    { id: "both" as const, label: "Delete for both", submit: action },
  ];

  return (
    <div className="flex flex-col">
      {options.map((opt) => (
        <form key={opt.id} action={opt.submit}>
          <input type="hidden" name="conversationId" value={conversationId} />
          <button
            type={armed === opt.id ? "submit" : "button"}
            onClick={
              armed === opt.id
                ? undefined
                : (e) => {
                    e.preventDefault();
                    setArmed(opt.id);
                  }
            }
            className="flex min-h-11 w-full items-center rounded-[14px] px-3 text-left text-sm font-medium text-danger transition-colors hover:bg-white/10"
          >
            {armed === opt.id ? "Tap again to delete" : opt.label}
          </button>
        </form>
      ))}
      {armed ? (
        <button
          type="button"
          onClick={() => setArmed(null)}
          className="flex min-h-11 w-full items-center rounded-[14px] px-3 text-left text-sm text-muted transition-colors hover:bg-white/10"
        >
          Keep it
        </button>
      ) : null}
    </div>
  );
}
