"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { AdminActionState } from "@/app/actions/admin";
import { reviewVerificationAction } from "@/app/actions/admin";

type Decision = "APPROVED" | "REJECTED";

/**
 * Approve or reject one Student ID. A rejection needs a written reason.
 * Both buttons ask for confirmation, and the decision is posted as a hidden
 * field so the server always receives it.
 */
export function ReviewDecision({ id }: { id: string }) {
  const [state, submit, pending] = useActionState<AdminActionState, FormData>(reviewVerificationAction, {});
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
    // A plain Enter press still needs a review note for a rejection.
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
        <label htmlFor={`note-${id}`}>Review note</label>
        <textarea
          className="input"
          id={`note-${id}`}
          name="note"
          rows={2}
          maxLength={300}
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
        <button className="primary small" type="button" disabled={pending} onClick={() => decide("APPROVED")}>
          {pending ? "Saving…" : "Approve"}
        </button>
        <button
          className="btn small danger"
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
            aria-labelledby={`decide-${id}`}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={`decide-${id}`}>
              {dialog === "APPROVED" ? "Approve this Student ID?" : "Reject this Student ID?"}
            </h2>
            <p>
              {dialog === "APPROVED"
                ? "The student can publish listings at once. The decision goes into the audit log and the student is told."
                : "The student cannot sell until a new ID is approved. Your note is sent to the student."}
            </p>
            <div className="modal-actions">
              <button className="btn small" type="button" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button
                className={dialog === "APPROVED" ? "primary small" : "primary small danger-solid"}
                type="button"
                autoFocus
                onClick={confirmDialog}
              >
                {dialog === "APPROVED" ? "Approve Student ID" : "Reject Student ID"}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
