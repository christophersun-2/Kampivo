"use client";

import { useActionState } from "react";
import { submitVerificationAction, type VerificationState } from "@/app/actions/verification";
import { Alert } from "@/components/ui";

export function VerificationForm({
  institution,
  embedded = false,
}: {
  institution: string;
  embedded?: boolean;
}) {
  const [state, submit, pending] = useActionState<VerificationState, FormData>(
    submitVerificationAction,
    {},
  );

  const form = (
    <>
      {!embedded && (
        <p className="sub" style={{ marginBottom: 16 }}>
          You must verify your Student ID before you can sell. Only admins can see your ID photo. It is
          never shown in the marketplace.
        </p>
      )}

      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}

      <form action={submit}>
        <div className={embedded ? "stack" : "formgrid"}>
          <div className="field">
            <label htmlFor="institution">
              Institution <span className="req">*</span>
            </label>
            <input
              className="input"
              id="institution"
              name="institution"
              defaultValue={institution}
              required
            />
          </div>
          <div className="field">
            <label htmlFor="studentIdNumber">
              Student ID number <span className="req">*</span>
            </label>
            <input
              className="input"
              id="studentIdNumber"
              name="studentIdNumber"
              required
              placeholder="U2019/1234567"
            />
          </div>
          <div className="field">
            <label htmlFor="document">
              Photo or PDF of your Student ID <span className="req">*</span>
            </label>
            <div className="filefield">
              <input
                id="document"
                name="document"
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                required
              />
            </div>
            <span className="hint">
              JPG, PNG, WebP or PDF up to 6 MB. Make sure the name and ID number are clear.
            </span>
          </div>
        </div>
        <div className="form-foot" style={{ marginTop: 16 }}>
          <button className="primary" type="submit" disabled={pending}>
            {pending ? "Uploading…" : "Send for review"}
          </button>
        </div>
      </form>
    </>
  );

  if (embedded) return form;

  return (
    <section id="verification" className="panel">
      <div className="panel-head">
        <div>
          <h2>Student ID verification</h2>
          <p>Send a photo of your Student ID. An admin reviews it, usually within one working day.</p>
        </div>
      </div>
      {form}
    </section>
  );
}
