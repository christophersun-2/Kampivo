"use client";

import { useActionState } from "react";
import {
  applyToSellAction,
  changePasswordAction,
  updateAvatarAction,
  updateProfileAction,
  updateShopAction,
  requestDeletionAction,
  cancelDeletionAction,
  type ProfileState,
} from "@/app/actions/profile";
import { Alert } from "@/components/ui";

export function ProfileForm({ fullName, phone }: { fullName: string; phone: string }) {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(updateProfileAction, {});

  return (
    <form action={submit} className="stack" style={{ gap: 14 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="field">
        <label htmlFor="fullName">Full name</label>
        <input
          className="input"
          id="fullName"
          name="fullName"
          defaultValue={fullName}
          maxLength={80}
          required
        />
      </div>
      <div className="field">
        <label htmlFor="phone">Phone number</label>
        <input
          className="input"
          id="phone"
          name="phone"
          defaultValue={phone}
          inputMode="numeric"
          placeholder="08031234567"
          required
        />
        <span className="hint">Buyers see this number only when you list an item.</span>
      </div>
      <div>
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}

export function AvatarForm({ hasPhoto }: { hasPhoto: boolean }) {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(updateAvatarAction, {});

  return (
    <form action={submit} className="stack" style={{ gap: 12 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="field">
        <label htmlFor="avatar">{hasPhoto ? "Replace your photo" : "Upload a photo"}</label>
        <input
          className="input"
          id="avatar"
          name="avatar"
          type="file"
          accept="image/jpeg,image/png,image/webp"
          required
        />
        <span className="hint">JPG, PNG or WebP. 2 MB maximum.</span>
      </div>
      <div>
        <button className="btn" type="submit" disabled={pending}>
          {pending ? "Uploading…" : "Upload photo"}
        </button>
      </div>
    </form>
  );
}

export function PasswordForm() {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(changePasswordAction, {});

  return (
    <form action={submit} className="stack" style={{ gap: 14 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="field">
        <label htmlFor="currentPassword">Current password</label>
        <input
          className="input"
          id="currentPassword"
          name="currentPassword"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>
      <div className="field">
        <label htmlFor="newPassword">New password</label>
        <input
          className="input"
          id="newPassword"
          name="newPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
        <span className="hint">At least 8 characters.</span>
      </div>
      <div className="field">
        <label htmlFor="confirmPassword">Repeat new password</label>
        <input
          className="input"
          id="confirmPassword"
          name="confirmPassword"
          type="password"
          autoComplete="new-password"
          minLength={8}
          required
        />
      </div>
      <div>
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Changing…" : "Change password"}
        </button>
      </div>
    </form>
  );
}


export function ShopForm({
  shopName,
  bio,
  shopLocation,
  openHours,
}: {
  shopName: string;
  bio: string;
  shopLocation: string;
  openHours: string;
}) {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(updateShopAction, {});
  return (
    <form action={submit} className="stack" style={{ gap: 14 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="field">
        <label htmlFor="shopName">Shop name</label>
        <input className="input" id="shopName" name="shopName" defaultValue={shopName} maxLength={80} placeholder="Ada's Gadgets" />
        <span className="hint">Shown on your shop page. Leave empty to use your full name.</span>
      </div>
      <div className="field">
        <label htmlFor="bio">About your shop</label>
        <textarea className="textarea" id="bio" name="bio" defaultValue={bio} maxLength={500} placeholder="What you sell, how fast you reply, and anything buyers should know." />
      </div>
      <div className="field">
        <label htmlFor="shopLocation">Pickup area</label>
        <input className="input" id="shopLocation" name="shopLocation" defaultValue={shopLocation} maxLength={160} placeholder="Nkpolu gate, Choba" />
      </div>
      <div className="field">
        <label htmlFor="openHours">Opening hours</label>
        <input className="input" id="openHours" name="openHours" defaultValue={openHours} maxLength={120} placeholder="Mon–Sat, 8am–8pm" />
      </div>
      <div>
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Save shop details"}
        </button>
      </div>
    </form>
  );
}


/**
 * The seller application form for a buyer-only student. It asks only for
 * the choice: keep buying and start selling, or sell only. The server
 * changes the account type in place. Nothing else on the account changes.
 */
export function ApplyToSellForm() {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(applyToSellAction, {});
  return (
    <form action={submit} className="stack" style={{ gap: 14 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      <div className="field">
        <label htmlFor="applyMode">What do you want to do?</label>
        <select className="select" id="applyMode" name="mode" defaultValue="BOTH">
          <option value="BOTH">Buy and sell</option>
          <option value="SELLER">Sell only</option>
        </select>
        <span className="hint">
          Your saved items, chats and account stay the same. You only add selling rights. You must
          verify your Student ID before you can post a listing.
        </span>
      </div>
      <div>
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Saving…" : "Apply to sell"}
        </button>
      </div>
    </form>
  );
}

/**
 * Ask an admin to delete this account. The student only sends the request.
 * The current password is required. Text explains that the account stays
 * open until an admin approves, and that the email, phone and Student ID
 * stay blocked for 30 days after an approved deletion.
 */
export function DeletionRequestForm({ pending: hasPending }: { pending: boolean }) {
  const [state, submit, pending] = useActionState<ProfileState, FormData>(requestDeletionAction, {});
  const [cancelState, cancelSubmit, cancelling] = useActionState<ProfileState, FormData>(cancelDeletionAction, {});
  return (
    <div className="stack" style={{ gap: 14 }}>
      {state.error && <Alert tone="error">{state.error}</Alert>}
      {state.ok && <Alert tone="ok">{state.ok}</Alert>}
      {cancelState.error && <Alert tone="error">{cancelState.error}</Alert>}
      {cancelState.ok && <Alert tone="ok">{cancelState.ok}</Alert>}
      {hasPending ? (
        <>
          <p className="sub" style={{ margin: 0 }}>
            Your deletion request is waiting for an admin. Your account stays open until an
            admin approves. You can cancel the request any time before that.
          </p>
          <form action={cancelSubmit}>
            <button className="btn" type="submit" disabled={cancelling}>
              {cancelling ? "Cancelling…" : "Cancel deletion request"}
            </button>
          </form>
        </>
      ) : (
        <form action={submit} className="stack" style={{ gap: 14 }}>
          <div className="field">
            <label htmlFor="deletePassword">Current password</label>
            <input
              className="input"
              id="deletePassword"
              name="password"
              type="password"
              autoComplete="current-password"
              required
            />
          </div>
          <div className="field">
            <label htmlFor="deleteReason">Reason (optional)</label>
            <textarea
              className="textarea"
              id="deleteReason"
              name="reason"
              maxLength={500}
              placeholder="Why do you want to delete your account?"
            />
            <span className="hint">
              An admin reviews every request. If approved, your account, listings, chats,
              saved items and files are removed. Your email, phone number and Student ID
              number cannot be used again for 30 days after deletion.
            </span>
          </div>
          <div>
            <button className="btn danger" type="submit" disabled={pending}>
              {pending ? "Sending…" : "Request account deletion"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
