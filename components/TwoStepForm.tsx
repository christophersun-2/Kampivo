"use client";

import { useActionState } from "react";
import {
  cancelTwoFactorAction,
  verifyTwoFactorAction,
  type AuthState,
} from "@/app/actions/auth";
import { Alert } from "@/components/ui";

export function TwoStepForm() {
  const [state, submit, pending] = useActionState<AuthState, FormData>(verifyTwoFactorAction, {});

  return (
    <div>
      {state.error && <Alert tone="error">{state.error}</Alert>}

      <form action={submit}>
        <div className="field">
          <label htmlFor="twoStepCode">6-digit code</label>
          <input
            className="input"
            id="twoStepCode"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            placeholder="123456"
            required
            autoFocus
          />
          <span className="hint">Open your authenticator app and type the current code.</span>
        </div>
        <button className="primary block" style={{ marginTop: 20 }} disabled={pending}>
          {pending ? "Checking code…" : "Open admin panel"}
        </button>
      </form>

      <form action={cancelTwoFactorAction} style={{ marginTop: 12 }}>
        <button className="btn block" type="submit">
          Start again
        </button>
      </form>
    </div>
  );
}
