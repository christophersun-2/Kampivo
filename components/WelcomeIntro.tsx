"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

const KEY = "kampivo.welcome.v1";

/**
 * A one-time welcome card for a first visit. It lives in the corner, so it
 * never pushes the page around, and a returning browser never sees it.
 */
export function WelcomeIntro({ signedIn }: { signedIn: boolean }) {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      if (!window.localStorage.getItem(KEY)) setShow(true);
    } catch {
      // Private mode may block storage. Show nothing rather than repeat it.
    }
  }, []);

  function close() {
    setShow(false);
    try {
      window.localStorage.setItem(KEY, "1");
    } catch {
      // Nothing to do. The card simply stays closed for this page view.
    }
  }

  if (!show) return null;

  return (
    <aside className="welcome" aria-label="Welcome to Kampivo">
      <div className="welcome-head">
        <b>Welcome to Kampivo</b>
        <button className="link-btn" type="button" onClick={close}>
          Close
        </button>
      </div>
      <ol className="welcome-steps">
        <li>Search or filter to find items on your campus.</li>
        <li>Press Save on an item to keep it in your list.</li>
        <li>Message the seller to agree a price and a place to meet.</li>
      </ol>
      <div className="welcome-actions">
        <button className="primary small" type="button" onClick={close}>
          Got it
        </button>
        <Link className="btn small" href={signedIn ? "/dashboard" : "/account"} onClick={close}>
          {signedIn ? "Open my account" : "Create an account"}
        </Link>
      </div>
    </aside>
  );
}
