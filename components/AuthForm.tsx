"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { loginAction, registerAction, type AuthState } from "@/app/actions/auth";
import { Alert } from "@/components/ui";

type Campus = { id: string; name: string; institution: string };

export function AuthForm({ campuses, mode }: { campuses: Campus[]; mode: "login" | "register" }) {
  const [tab, setTab] = useState<"login" | "register">(mode);
  const [loginState, loginSubmit, loginPending] = useActionState<AuthState, FormData>(loginAction, {});
  const [regState, regSubmit, regPending] = useActionState<AuthState, FormData>(registerAction, {});

  const error = tab === "login" ? loginState.error : regState.error;

  return (
    <div>
      <div className="tabs" role="tablist" aria-label="Account access">
        <button
          type="button"
          role="tab"
          aria-selected={tab === "login"}
          className={tab === "login" ? "active" : ""}
          onClick={() => setTab("login")}
        >
          Sign in
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === "register"}
          className={tab === "register" ? "active" : ""}
          onClick={() => setTab("register")}
        >
          Create account
        </button>
      </div>

      {error && <Alert tone="error">{error}</Alert>}

      {tab === "login" ? (
        <form action={loginSubmit}>
          <div className="stack" style={{ gap: 14 }}>
            <div className="field">
              <label htmlFor="loginEmail">Email address</label>
              <input
                className="input"
                id="loginEmail"
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="loginPassword">Password</label>
              <input
                className="input"
                id="loginPassword"
                name="password"
                type="password"
                autoComplete="current-password"
                required
              />
            </div>
          </div>
          <button className="primary block" style={{ marginTop: 20 }} disabled={loginPending}>
            {loginPending ? "Signing in…" : "Sign in"}
          </button>
        </form>
      ) : (
        <form action={regSubmit}>
          <div className="formgrid" style={{ gap: 14 }}>
            <div className="field full">
              <label htmlFor="regName">Full name</label>
              <input className="input" id="regName" name="fullName" autoComplete="name" required />
            </div>
            <div className="field full">
              <label htmlFor="regEmail">Email address</label>
              <input
                className="input"
                id="regEmail"
                name="email"
                type="email"
                autoComplete="email"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="regPhone">Phone number</label>
              <input
                className="input"
                id="regPhone"
                name="phone"
                inputMode="numeric"
                placeholder="08031234567"
                autoComplete="tel"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="regCampus">Campus</label>
              <select
                className="select"
                id="regCampus"
                name="campusId"
                required
                defaultValue={campuses[0]?.id ?? ""}
              >
                {campuses.map((campus) => (
                  <option key={campus.id} value={campus.id}>
                    {campus.name} — {campus.institution}
                  </option>
                ))}
              </select>
            </div>
            <div className="field full">
              <label htmlFor="regRole">I want to</label>
              <select className="select" id="regRole" name="role" defaultValue="BOTH">
                <option value="BOTH">Buy and sell</option>
                <option value="BUYER">Buy only</option>
                <option value="SELLER">Sell only</option>
              </select>
            </div>
            <div className="field full">
              <label htmlFor="regPassword">Password</label>
              <input
                className="input"
                id="regPassword"
                name="password"
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
              />
              <span className="hint">At least 8 characters. Do not use your Student ID number.</span>
            </div>
          </div>
          <button className="primary block" style={{ marginTop: 20 }} disabled={regPending}>
            {regPending ? "Creating account…" : "Create account"}
          </button>
          <p className="hint" style={{ marginTop: 12 }}>
            To sell, upload your Student ID after you sign up. An admin reviews it.
          </p>
        </form>
      )}

      <p className="auth-foot">
        <Link href="/">Continue browsing without an account</Link>
      </p>
    </div>
  );
}
