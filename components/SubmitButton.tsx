"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

/**
 * A submit button for server-action forms. While the action runs it is
 * disabled, so a double click cannot send the same request twice, and it
 * shows the pending label. Screen readers hear the busy state.
 */
export function SubmitButton({
  children,
  pendingLabel = "Working…",
  className = "btn",
}: {
  children: ReactNode;
  pendingLabel?: string;
  className?: string;
}) {
  const { pending } = useFormStatus();

  return (
    <button className={className} type="submit" disabled={pending} aria-busy={pending || undefined}>
      {pending ? pendingLabel : children}
    </button>
  );
}
