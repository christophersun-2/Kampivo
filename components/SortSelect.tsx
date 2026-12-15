"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function SortSelectInner({ value }: { value: string }) {
  const router = useRouter();
  const params = useSearchParams();

  return (
    <select
      className="select slim"
      aria-label="Sort listings"
      value={value}
      onChange={(event) => {
        const next = new URLSearchParams(params.toString());
        // A new sort order starts from the first page, not an old cursor.
        next.delete("after");
        next.delete("before");
        next.delete("page");
        next.set("sort", event.target.value);
        router.push(`/?${next.toString()}`);
      }}
    >
      <option value="recent">Newest first</option>
      <option value="low">Price: low to high</option>
      <option value="high">Price: high to low</option>
    </select>
  );
}

// useSearchParams needs a boundary on a static page, or the build stops.
export function SortSelect({ value }: { value: string }) {
  return (
    <Suspense fallback={<select className="select slim" aria-label="Sort listings" defaultValue={value} disabled><option value="recent">Newest first</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select>}>
      <SortSelectInner value={value} />
    </Suspense>
  );
}
