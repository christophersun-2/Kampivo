"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { AdminActionState } from "@/app/actions/admin";
import { resolveReportAction } from "@/app/actions/admin";

type Decision = "ACTIONED" | "DISMISSED";

/** Action a report or dismiss it. The reporter is told the outcome. */
export function ReportResolve({ id }: { id: string }) {
  const [state, submit, pending] = useActionState<AdminActionState, FormData>(resolveReportAction, {});
  const [dialog, setDialog] = useState<Decision | null>(null);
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
    event.preventDefault();
  }

  function decide(next: Decision) {
    setDialog(next);
  }

  function confirmDialog() {
    if (!dialog) return;
    if (decisionInput.current) decisionInput.current.value = dialog;
    confirmed.current = true;
    setDialog(null);
    formRef.current?.requestSubmit();
  }

  return (
    <form ref={formRef} action={submit} onSubmit={onSubmit} className="review-decision">
      <input type="hidden" name="id" value={id} />
      <input ref={decisionInput} type="hidden" name="decision" defaultValue="" />

      <div className="field">
        <label htmlFor={`report-note-${id}`}>Resolution note</label>
        {/* Uncontrolled on purpose. The note must survive the dialog
            re-render, so the browser keeps the typed value and the form
            sends it as it is. */}
        <textarea
          className="input"
          id={`report-note-${id}`}
          name="note"
          rows={2}
          maxLength={500}
          defaultValue=""
          placeholder="What did you do? This goes to the audit log."
        />
      </div>

      <div className="review-buttons">
        <button className="primary small" type="button" disabled={pending} onClick={() => decide("ACTIONED")}>
          {pending ? "Saving…" : "Action taken"}
        </button>
        <button className="btn small" type="button" disabled={pending} onClick={() => decide("DISMISSED")}>
          Dismiss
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
            aria-labelledby={`report-decide-${id}`}
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id={`report-decide-${id}`}>
              {dialog === "ACTIONED" ? "Mark as actioned?" : "Dismiss this report?"}
            </h2>
            <p>
              {dialog === "ACTIONED"
                ? "The report leaves the open queue. The reporter is told action was taken, and the decision goes into the audit log."
                : "The report leaves the open queue. The reporter is told it was reviewed, and the decision goes into the audit log."}
            </p>
            <div className="modal-actions">
              <button className="btn small" type="button" onClick={() => setDialog(null)}>
                Cancel
              </button>
              <button
                className={dialog === "ACTIONED" ? "primary small" : "primary small danger-solid"}
                type="button"
                autoFocus
                onClick={confirmDialog}
              >
                {dialog === "ACTIONED" ? "Action taken" : "Dismiss report"}
              </button>
            </div>
          </div>
        </div>
      )}
    </form>
  );
}
