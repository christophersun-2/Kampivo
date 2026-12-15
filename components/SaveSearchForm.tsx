"use client";

import { useActionState } from "react";
import { saveSearchAction, type SavedSearchState } from "@/app/actions/saved-searches";

export function SaveSearchForm({
  query,
  category,
  condition,
  campusSlug,
  min,
  max,
  verifiedOnly,
  hasFilters,
}: {
  query: string;
  category: string;
  condition: string;
  campusSlug: string;
  min: string;
  max: string;
  verifiedOnly: boolean;
  hasFilters: boolean;
}) {
  const [state, submit, pending] = useActionState<SavedSearchState, FormData>(
    saveSearchAction,
    {},
  );

  if (!hasFilters) return null;

  return (
    <form action={submit} className="save-search-form">
      <input type="hidden" name="query" value={query} />
      <input type="hidden" name="category" value={category} />
      <input type="hidden" name="condition" value={condition} />
      <input type="hidden" name="campusSlug" value={campusSlug} />
      <input type="hidden" name="min" value={min} />
      <input type="hidden" name="max" value={max} />
      {verifiedOnly && <input type="hidden" name="verifiedOnly" value="1" />}
      <button className="btn small" type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save this search"}
      </button>
      {state.ok && (
        <span className="save-search-ok" role="status">
          {state.ok}
        </span>
      )}
      {state.error && (
        <span className="save-search-error" role="alert">
          {state.error}
        </span>
      )}
    </form>
  );
}
