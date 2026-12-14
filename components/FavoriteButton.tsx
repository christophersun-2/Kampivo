"use client";

import { useActionState, useEffect, useState } from "react";
import { toggleFavoriteAction, type FavoriteState } from "@/app/actions/favorites";
import { HeartIcon } from "@/components/icons";
import { toast } from "@/components/Toaster";

/**
 * Save or remove a listing. The heart flips at once, the button waits for the
 * server, and the result is confirmed with a toast. A failed save goes back
 * to the last known state and says what happened.
 */
export function FavoriteButton({
  listingId,
  saved,
}: {
  listingId: string;
  saved: boolean;
}) {
  const [state, submit, pending] = useActionState<FavoriteState, FormData>(toggleFavoriteAction, {});
  const [isSaved, setIsSaved] = useState(saved);

  useEffect(() => {
    if (state.ok) {
      setIsSaved(!!state.saved);
      toast(state.saved ? "Saved to your list." : "Removed from your saved list.");
    } else if (state.error) {
      setIsSaved(saved);
      toast(state.error, "error");
    }
    // `saved` is the value from the server render, so it only changes after a refresh.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <form
      action={submit}
      className="save-row"
      onSubmit={() => setIsSaved((current) => !current)}
    >
      <input type="hidden" name="listingId" value={listingId} />
      <button
        className={`btn block ${isSaved ? "saved" : ""}`}
        type="submit"
        disabled={pending}
        aria-pressed={isSaved}
        aria-busy={pending || undefined}
      >
        <HeartIcon />
        {pending
          ? isSaved
            ? "Saving…"
            : "Removing…"
          : isSaved
            ? "Saved — remove from list"
            : "Save this item"}
      </button>
    </form>
  );
}
