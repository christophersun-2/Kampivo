"use client";

import { useActionState, useState } from "react";
import { submitReportAction, type ReportState } from "@/app/actions/reports";
import { FlagIcon } from "@/components/icons";

/**
 * Report a listing or a seller. The button opens a small panel. The form
 * posts to a server action that checks the signed-in user and the target.
 */
const REPORT_REASON_OPTIONS = [
  "Scam or fraud",
  "Stolen or fake item",
  "Wrong price or misleading details",
  "Prohibited item",
  "Harassment or abuse",
  "Other",
] as const;

export function ReportForm({
  targetType,
  listingId,
  reportedUserId,
  conversationId,
}: {
  targetType: "LISTING" | "USER" | "CONVERSATION";
  listingId?: string;
  reportedUserId?: string;
  conversationId?: string;
}) {
  const [state, submit, pending] = useActionState<ReportState, FormData>(submitReportAction, {});
  const [open, setOpen] = useState(false);

  if (state.ok) {
    return (
      <p className="report-done" role="status">
        <FlagIcon size={13} /> {state.ok}
      </p>
    );
  }

  return (
    <div className="report-box">
      <button type="button" className="btn small ghost" onClick={() => setOpen((value) => !value)}>
        <FlagIcon size={13} /> Report this {targetType === "LISTING" ? "listing" : targetType === "USER" ? "seller" : "conversation"}
      </button>

      {open && (
        <form action={submit} className="report-form">
          <input type="hidden" name="targetType" value={targetType} />
          {listingId && <input type="hidden" name="listingId" value={listingId} />}
          {reportedUserId && <input type="hidden" name="reportedUserId" value={reportedUserId} />}
          {conversationId && <input type="hidden" name="conversationId" value={conversationId} />}

          <div className="field">
            <label htmlFor={`report-reason-${targetType}`}>
              Reason <span className="req">*</span>
            </label>
            <select className="select" id={`report-reason-${targetType}`} name="reason" required defaultValue="">
              <option value="" disabled>
                Choose a reason
              </option>
              {REPORT_REASON_OPTIONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor={`report-details-${targetType}`}>Details (optional)</label>
            <textarea
              className="textarea"
              id={`report-details-${targetType}`}
              name="details"
              rows={3}
              maxLength={1000}
              placeholder="What should a moderator look at first?"
            />
          </div>

          {state.error && (
            <p className="form-msg bad" role="alert">
              {state.error}
            </p>
          )}

          <div className="report-actions">
            <button className="btn small" type="submit" disabled={pending}>
              {pending ? "Sending…" : "Send report"}
            </button>
            <button className="btn small ghost" type="button" onClick={() => setOpen(false)}>
              Cancel
            </button>
          </div>
          <p className="hint">A moderator reviews every report. Do not share false reports.</p>
        </form>
      )}
    </div>
  );
}
