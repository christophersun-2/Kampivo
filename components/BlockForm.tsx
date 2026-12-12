"use client";

import { useActionState } from "react";
import { toggleBlockAction, type BlockState } from "@/app/actions/messages";
import { Alert } from "@/components/ui";
import { BanIcon } from "@/components/icons";

export function BlockForm({ otherUserId, otherName, blocked }: { otherUserId: string; otherName: string; blocked: boolean }) {
  const [state, submit, pending] = useActionState<BlockState, FormData>(toggleBlockAction, {});
  return (
    <form action={submit}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <input type="hidden" name="otherUserId" value={otherUserId} />
      <button className={blocked ? "primary" : "btn danger"} type="submit" disabled={pending}>
        <BanIcon />
        {pending ? "Working…" : blocked ? `Unblock ${otherName}` : `Block ${otherName}`}
      </button>
      <p className="hint" style={{ marginTop: 6 }}>
        {blocked ? "They can message you again after you unblock." : "Blocked people cannot message you. You can unblock any time."}
      </p>
    </form>
  );
}
