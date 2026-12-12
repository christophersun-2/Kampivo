"use client";

import { useActionState } from "react";
import Link from "next/link";
import { createListingAction, type ListingState } from "@/app/actions/listings";
import { CONDITION_LABELS } from "@/src/lib/format";
import type { CategoryOption } from "@/components/ListingCard";
import { Alert } from "@/components/ui";

export function ListingForm({ categories }: { categories: CategoryOption[] }) {
  const [state, submit, pending] = useActionState<ListingState, FormData>(createListingAction, {});

  return (
    <form action={submit} className="panel form-card">
      {state.error && <Alert tone="error">{state.error}</Alert>}

      <div className="form-section">
        <div className="form-section-head">
          <h3>Item details</h3>
          <p>Buyers see this first. Use the real name and condition.</p>
        </div>
        <div className="formgrid">
          <div className="field full">
            <label htmlFor="title">
              Title <span className="req">*</span>
            </label>
            <input
              className="input"
              id="title"
              name="title"
              required
              maxLength={120}
              placeholder="Samsung Galaxy A54 128GB"
            />
          </div>
          <div className="field">
            <label htmlFor="category">
              Category <span className="req">*</span>
            </label>
            <select className="select" id="category" name="category" required defaultValue={categories[0]?.key ?? "ELECTRONICS"}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="condition">
              Condition <span className="req">*</span>
            </label>
            <select className="select" id="condition" name="condition" defaultValue="GOOD">
              {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="price">
              Price (₦) <span className="req">*</span>
            </label>
            <input
              className="input"
              id="price"
              name="price"
              type="number"
              min="100"
              step="1"
              inputMode="numeric"
              required
              placeholder="0"
            />
            <span className="hint">Buyers pay you directly when you meet.</span>
          </div>
          <div className="field">
            <label htmlFor="quantity">Quantity available</label>
            <select className="select" id="quantity" name="quantity" defaultValue="1">
              <option value="1">1 item</option>
              <option value="2">2 items</option>
              <option value="3">3 items</option>
              <option value="5">5 items</option>
              <option value="10">10 items</option>
            </select>
            <span className="hint">How many identical items you have.</span>
          </div>
          <div className="field">
            <label htmlFor="expiryDays">Keep listing live for</label>
            <select className="select" id="expiryDays" name="expiryDays" defaultValue="">
              <option value="">Default period</option>
              <option value="7">7 days</option>
              <option value="14">14 days</option>
              <option value="30">30 days</option>
              <option value="60">60 days</option>
              <option value="90">90 days</option>
            </select>
            <span className="hint">After this, the listing moves to expired. You can resend it any time.</span>
          </div>
          <div className="field">
            <label htmlFor="location">
              Pickup location <span className="req">*</span>
            </label>
            <input
              className="input"
              id="location"
              name="location"
              required
              placeholder="Nkpolu campus gate"
            />
          </div>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-head">
          <h3>Description</h3>
          <p>Say what is included and any faults. Honest listings sell faster.</p>
        </div>
        <div className="field">
          <label htmlFor="description">
            Description <span className="req">*</span>
          </label>
          <textarea
            className="textarea"
            id="description"
            name="description"
            required
            minLength={20}
            maxLength={3000}
            placeholder="Describe the item, its condition, what is included and anything buyers should know."
          />
          <span className="hint">At least 20 characters.</span>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-head">
          <h3>Photos</h3>
          <p>Up to 4 photos. The first photo becomes the cover.</p>
        </div>
        <div className="field">
          <label htmlFor="images" className="sr-only">
            Photos
          </label>
          <div className="filefield">
            <input
              id="images"
              name="images"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
            />
          </div>
          <span className="hint">JPG, PNG or WebP. 6 MB maximum per photo.</span>
        </div>
      </div>

      <div className="form-foot">
        <button className="primary" type="submit" disabled={pending}>
          {pending ? "Sending…" : "Send for review"}
        </button>
        <Link className="btn" href="/dashboard">
          Cancel
        </Link>
        <span className="spacer" />
        <span className="hint">You can pause or remove the listing later.</span>
      </div>
    </form>
  );
}
