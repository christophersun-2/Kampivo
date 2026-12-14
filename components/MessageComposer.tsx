"use client";

import { useActionState, useEffect, useRef } from "react";
import { sendMessageAction, type MessageState } from "@/app/actions/messages";
import { Alert } from "@/components/ui";
import { toast } from "@/components/Toaster";

export function MessageComposer({ conversationId }: { conversationId: string }) {
  const [state, submit, pending] = useActionState<MessageState, FormData>(sendMessageAction, {});
  const formRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    if (state.ok) {
      formRef.current?.reset();
      toast("Message sent.");
    }
  }, [state]);

  return (
    <form action={submit} ref={formRef} className="composer">
      {state.error && (
        <Alert tone="error">
          <span>{state.error} Your text is still here.</span>{" "}
          <button className="link-btn" type="submit" disabled={pending}>
            {pending ? "Trying again…" : "Try again"}
          </button>
        </Alert>
      )}
      <input type="hidden" name="conversationId" value={conversationId} />
      <label className="sr-only" htmlFor="messageBody">
        Message
      </label>
      <textarea
        className="textarea composer-input"
        id="messageBody"
        name="body"
        rows={2}
        data-max-height="180"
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
