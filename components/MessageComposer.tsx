"use client";

import { useActionState, useEffect, useRef } from "react";
import { sendMessageAction, type MessageState } from "@/app/actions/messages";
import { Alert } from "@/components/ui";

export function MessageComposer({ conversationId }: { conversationId: string }) {
  const [state, submit, pending] = useActionState<MessageState, FormData>(sendMessageAction, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form action={submit} ref={formRef} className="composer">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="conversationId" value={conversationId} />
      <label className="sr-only" htmlFor="messageBody">
        Message
      </label>
      <textarea
        className="textarea composer-input"
        id="messageBody"
        name="body"
        rows={2}
        maxLength={2000}
        required
        placeholder="Write a message…"
      />
      <button className="primary" type="submit" disabled={pending}>
        {pending ? "Sending…" : "Send"}
      </button>
    </form>
  );
}
