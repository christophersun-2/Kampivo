"use client";

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react";
import type { AdminActionState } from "@/app/actions/admin";

type Action = (state: AdminActionState, formData: FormData) => Promise<AdminActionState>;

/**
 * A small admin form with an optional confirmation dialog and inline feedback.
 * It never posts twice while the action is running.
 */
export function ActionForm({
  action,
  fields,
  label,
  size = "small",
  variant = "btn",
  confirm,
  children,
  align = "end",
  formId,
  extraFields,
}: {
  formId?: string;
  extraFields?: Record<string, string[]>;
  action: Action;
  fields?: Record<string, string>;
  label: string;
  size?: "small" | "normal";
  variant?: "btn" | "primary";
  confirm?: { title: string; body: string; confirmLabel: string };
  children?: ReactNode;
  align?: "end" | "start";
}) {
  const [state, submit, pending] = useActionState<AdminActionState, FormData>(action, {});
  const formRef = useRef<HTMLFormElement>(null);
  const [open, setOpen] = useState(false);
  const allowSubmit = useRef(false);
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    confirmButton.current?.focus();
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open]);

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    if (allowSubmit.current) {
      allowSubmit.current = false;
      return;
    }
    if (confirm) {
      event.preventDefault();
      setOpen(true);
    }
  }

  const buttonClass = `${variant === "primary" ? "primary" : "btn"} ${size === "small" ? "small" : ""}`.trim();

  return (
    <form ref={formRef} id={formId} action={submit} onSubmit={onSubmit} className="admin-action-form">
      {Object.entries(fields ?? {}).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {Object.entries(extraFields ?? {}).map(([name, values]) =>
        values.map((value, i) => <input key={`${name}-${i}`} type="hidden" name={name} value={value} />),
      )}
      {children}
      <button className={buttonClass} type="submit" disabled={pending}>
        {pending ? "Working…" : label}
      </button>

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

      {open && confirm && (
        <div className="modal-backdrop" onClick={() => setOpen(false)}>
          <div
            className="modal"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="confirm-title"
            aria-describedby="confirm-body"
            onClick={(event) => event.stopPropagation()}
          >
            <h2 id="confirm-title">{confirm.title}</h2>
            <p id="confirm-body">{confirm.body}</p>
            <div className="modal-actions">
              <button className="btn small" type="button" onClick={() => setOpen(false)}>
                Cancel
              </button>
              <button
                ref={confirmButton}
                className="primary small danger-solid"
                type="button"
                onClick={() => {
                  setOpen(false);
                  allowSubmit.current = true;
                  formRef.current?.requestSubmit();
                }}
              >
                {confirm.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}

      <style>{align === "start" ? ".admin-action-form{justify-content:flex-start}" : ""}</style>
    </form>
  );
}
