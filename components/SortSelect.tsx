"use client";

import { useRouter, useSearchParams } from "next/navigation";

export function SortSelect({ value }: { value: string }) {
  const router = useRouter();
  const params = useSearchParams();

  return (
    <select
      className="select slim"
      aria-label="Sort listings"
      value={value}
      onChange={(event) => {
        const next = new URLSearchParams(params.toString());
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
