"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  decideDeletionAction,
  type DeletionDecisionState,
} from "@/app/actions/admin";

type Decision = "APPROVED" | "REJECTED";

/**
 * Approve or reject one account deletion request. Rejection needs a note.
 * Approval removes the account and blocks the email, phone and Student ID
 * for 30 days. Both buttons ask for confirmation first.
 */
export function DeletionDecision({
  id,
  name,
  email,
}: {
  id: string;
  name: string;
  email: string;
}) {
  const [state, submit, pending] = useActionState<DeletionDecisionState, FormData>(
    decideDeletionAction,
    {},
  );
  const [dialog, setDialog] = useState<Decision | null>(null);
  const [note, setNote] = useState("");
  const formRef = useRef<HTMLFormElement>(null);
  const decisionInput = useRef<HTMLInputElement>(null);
  const confirmed = useRef(false);

  useEffect(() => {
    if (!dialog) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setDialog(null);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [dialog]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (confirmed.current) {
      confirmed.current = false;
      return;
    }
    if (decisionInput.current?.value === "REJECTED" && note.trim().length < 10) {
      event.preventDefault();
    }
  }

  function decide(next: Decision) {
    if (next === "REJECTED" && note.trim().length < 10) return;
    setDialog(next);
  }

  function confirmDialog() {
    if (!dialog) return;
    if (decisionInput.current) decisionInput.current.value = dialog;
    confirmed.current = true;
    setDialog(null);
    formRef.current?.requestSubmit();
  }

  const rejectBlocked = note.trim().length < 10;

  return (
    <form ref={formRef} action={submit} onSubmit={onSubmit} className="review-decision">
      <input type="hidden" name="id" value={id} />
      <input ref={decisionInput} type="hidden" name="decision" defaultValue="" />

      <div className="field">
        <label htmlFor={`del-note-${id}`}>Note</label>
        <textarea
          className="input"
          id={`del-note-${id}`}
          name="note"
          rows={2}
          maxLength={500}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="Required when you reject. The student sees this note."
        />
        <span className="hint">
          {note.trim().length > 0 && rejectBlocked
            ? "Write at least 10 characters to reject."
            : "Approval notes are optional."}
        </span>
      </div>

      <div className="review-buttons">
        <button
          className="primary small danger-solid"
          type="button"
          disabled={pending}
          onClick={() => decide("APPROVED")}
        >
          {pending ? "Saving…" : "Approve deletion"}
        </button>
        <button
          className="btn small"
          type="button"
          disabled={pending || rejectBlocked}
          onClick={() => decide("REJECTED")}
        >
          Reject
        </button>
      </div>

      {state.error && (
        <p className="form-msg bad" role="alert">
          {state.error}
        </p>
      )}
      {state.ok && (
        <p className="form-msg ok" role="status">
          {state.ok}
        </p>
      )}

      {dialog && (
        <div className="modal-backdrop" onClick={() => setDialog(null)}>
          <div
            className="modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={`deldecide-${id}`}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={`deldecide-${id}`}>
              {dialog === "APPROVED" ? "Delete this account?" : "Reject this deletion request?"}
            </h2>
            <p>
              {dialog === "APPROVED"
                ? `${name} (${email}) and all of their data will be removed at once. The email, phone and Student ID stay blocked for 30 days. This cannot be undone.`
                : `${name} keeps the account. Your note is sent to the student.`}
            </p>
            <div className="modal-actions">
              <button className="btn small" type="button" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button
                className={dialog === "APPROVED" ? "primary small danger-solid" : "primary small"}
                type="button"
                autoFocus
                onClick={confirmDialog}
              >
                {dialog === "APPROVED" ? "Delete account" : "Reject request"}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
