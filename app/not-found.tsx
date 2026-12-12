import Link from "next/link";
import type { Metadata } from "next";
import { EmptyState } from "@/components/ui";
import { SearchIcon } from "@/components/icons";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <div style={{ maxWidth: 640, margin: "24px auto 0" }}>
      <EmptyState
        icon={<SearchIcon />}
        title="Page not found"
        description="This page or listing does not exist, or it is no longer available."
        action={
          <Link className="primary" href="/">
            Back to the marketplace
          </Link>
        }
      />
    </div>
  );
}
