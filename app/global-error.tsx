"use client";

import { useEffect } from "react";

/**
 * The last screen, if the root shell itself fails. It must not read the
 * database or the settings, and it must not show a reference number.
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

  const retry = () => {
    try {
      reset();
    } catch {
      window.location.reload();
    }
  };

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#f7f6f2", color: "#14181a" }}>
        <main
          style={{
            maxWidth: 640,
            margin: "48px auto",
            padding: "24px",
            textAlign: "center",
          }}
        >
          <h1 style={{ fontSize: 20, margin: "0 0 8px" }}>Something went wrong</h1>
          <p style={{ fontSize: 14, color: "#5f6968", margin: "0 0 20px" }}>
            The page could not load. Try again. If it keeps failing, come back in a few minutes.
          </p>
          <button
            type="button"
            onClick={retry}
            style={{
              height: 36,
              padding: "0 16px",
              border: "1px solid #14523c",
              borderRadius: 6,
              background: "#14523c",
              color: "#fff",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
