"use client";

import { EmptyState } from "@/components/ui";
import { AlertIcon } from "@/components/icons";

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <div style={{ maxWidth: 640, margin: "24px auto 0" }}>
      <EmptyState
        icon={<AlertIcon />}
        title="Something went wrong"
        description="The page could not load. Try again. If it keeps failing, come back in a few minutes."
        action={
          <button className="primary" type="button" onClick={reset}>
            Try again
          </button>
        }
      />
    </div>
  );
}
