"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

export function SiteFooter() {
  const pathname = usePathname();
  if (pathname.startsWith("/admin")) return null;

  return (
    <footer className="footer">
      <div className="footer-in">
        <div className="footer-brand">
          <strong>
            kampi<span>vo</span>
          </strong>
          <p>The campus marketplace for students. Every seller has a Student ID checked by our team.</p>
        </div>

        <div className="footer-cols">
          <div className="footer-col">
            <h3>Marketplace</h3>
            <Link href="/">Browse listings</Link>
            <Link href="/sell">Post a listing</Link>
            <Link href="/saved">Saved items</Link>
            <Link href="/account">Sign in</Link>
          </div>
          <div className="footer-col">
            <h3>Trust and safety</h3>
            <span>Student ID verification</span>
            <span>Campus trading only</span>
            <span>Direct contact before you pay</span>
          </div>
        </div>
      </div>
      <div className="footer-base">
        <span>© {new Date().getFullYear()} Kampivo. All rights reserved.</span>
        <span>Made for Nigerian campuses</span>
      </div>
    </footer>
  );
}
