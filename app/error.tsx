"use client";

import { useEffect } from "react";
import { EmptyState } from "@/components/ui";
import { AlertIcon } from "@/components/icons";

/**
 * The screen a user sees when a page fails. It sends the message and the
 * Next.js digest to the server once, so the same failure appears in
 * /admin?tab=diagnostics without the user needing to explain it.
 */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    try {
      void fetch("/api/diagnostics/client", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          message: error.message || "Page failed",
          digest: error.digest,
          stack: error.stack,
          path: window.location.pathname,
        }),
        keepalive: true,
      }).catch(() => {});
    } catch {
      // The error screen must never fail because the report failed.
    }
  }, [error]);

  // On a serverless host a soft reset re-renders in the same place. If the
  // page failed before its shell (for example the database is down), that
  // retry fails the same way and looks like a dead button. A full reload
  // starts the page again from the address bar, like a first visit.
  const retry = () => {
    try {
      reset();
    } catch {
      window.location.reload();
    }
  };

  return (
    <div style={{ maxWidth: 640, margin: "24px auto 0" }}>
      <EmptyState
        icon={<AlertIcon />}
        title="Something went wrong"
        description="The page could not load. Try again. If it keeps failing, come back in a few minutes."
        action={
          <button className="primary" type="button" onClick={retry}>
            Try again
          </button>
        }
      />
    </div>
  );
}
