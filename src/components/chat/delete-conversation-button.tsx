"use client";

import { useState } from "react";

/**
 * Two-tap confirm for the destructive delete-conversation action.
 * First tap arms, second tap submits. Avoids native confirm() dialogs,
 * which look foreign next to the rest of the UI.
 */
export function DeleteConversationButton({
  conversationId,
  action,
}: {
  conversationId: string;
  action: (formData: FormData) => Promise<void>;
}) {
  const [armed, setArmed] = useState(false);

  return (
    <form action={action} className="flex flex-col gap-1">
      <input type="hidden" name="conversationId" value={conversationId} />
      <button
        type={armed ? "submit" : "button"}
        onClick={
          armed
            ? undefined
            : (e) => {
                e.preventDefault();
                setArmed(true);
              }
        }
        className="inline-flex min-h-11 items-center text-left font-medium text-danger"
      >
        {armed ? "Tap again to delete this conversation" : "Delete this conversation"}
      </button>
      <p className="text-xs text-faint">
        Deletes the whole chat and its images for both of you. This can&apos;t be undone.
      </p>
      {armed ? (
        <button
          type="button"
          onClick={() => setArmed(false)}
          className="inline-flex min-h-11 items-center text-left text-xs text-muted"
        >
          Keep it
        </button>
      ) : null}
    </form>
  );
}
