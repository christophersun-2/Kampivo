"use client";

import { useActionState } from "react";
import Link from "next/link";
import { updateListingAction, type ListingState } from "@/app/actions/listings";
import { CONDITION_LABELS } from "@/src/lib/format";
import type { CategoryOption } from "@/components/ListingCard";
import { Alert } from "@/components/ui";

export type ListingEditValues = {
  id: string;
  title: string;
  description: string;
  priceNaira: number;
  category: string;
  condition: string;
  location: string;
  imageCount: number;
  quantity?: number;
  expiresAt?: string | null;
};

/** Edit form for an owned listing. Saving sends it back for admin review. */
export function ListingEditForm({ listing, categories }: { listing: ListingEditValues; categories: CategoryOption[] }) {
  const [state, submit, pending] = useActionState<ListingState, FormData>(updateListingAction, {});

  return (
    <form action={submit} className="panel form-card">
      {state.error && <Alert tone="error">{state.error}</Alert>}
      <input type="hidden" name="id" value={listing.id} />

      <div className="form-section">
        <div className="form-section-head">
          <h3>Item details</h3>
          <p>Buyers see this first. Use the real name and condition.</p>
        </div>
        <div className="formgrid">
          <div className="field full">
            <label htmlFor="edit-title">
              Title <span className="req">*</span>
            </label>
            <input
              className="input"
              id="edit-title"
              name="title"
              required
              maxLength={120}
              defaultValue={listing.title}
            />
          </div>
          <div className="field">
            <label htmlFor="edit-category">
              Category <span className="req">*</span>
            </label>
            <select className="select" id="edit-category" name="category" required defaultValue={listing.category}>
              {categories.map((c) => (
                <option key={c.key} value={c.key}>
                  {c.label}
                </option>
              ))}
              {!categories.some((c) => c.key === listing.category) && <option value={listing.category}>{listing.category}</option>}
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-condition">
              Condition <span className="req">*</span>
            </label>
            <select className="select" id="edit-condition" name="condition" defaultValue={listing.condition}>
              {Object.entries(CONDITION_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor="edit-price">
              Price (₦) <span className="req">*</span>
            </label>
            <input
              className="input"
              id="edit-price"
              name="price"
              type="number"
              min="100"
              step="1"
              inputMode="numeric"
              required
              defaultValue={listing.priceNaira}
            />
            <span className="hint">Buyers pay you directly when you meet.</span>
          </div>
          <div className="field">
            <label htmlFor="edit-quantity">Quantity available</label>
            <input className="input" id="edit-quantity" name="quantity" type="number" min={1} max={99} defaultValue={listing.quantity ?? 1} />
          </div>
          <div className="field">
            <label htmlFor="edit-expiryDays">Keep listing live for</label>
            <select className="select" id="edit-expiryDays" name="expiryDays" defaultValue="">
              <option value="">Default period</option>
              <option value="7">7 days from now</option>
              <option value="14">14 days from now</option>
              <option value="30">30 days from now</option>
              <option value="60">60 days from now</option>
              <option value="90">90 days from now</option>
            </select>
            <span className="hint">Saving restarts the live period. Current end: {listing.expiresAt ? new Date(listing.expiresAt).toLocaleDateString("en-NG") : "not set"}.</span>
          </div>
          <div className="field">
            <label htmlFor="edit-location">
              Pickup location <span className="req">*</span>
            </label>
            <input
              className="input"
              id="edit-location"
              name="location"
              required
              maxLength={120}
              defaultValue={listing.location}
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
          <label htmlFor="edit-description">
            Description <span className="req">*</span>
          </label>
          <textarea
            className="textarea"
            id="edit-description"
            name="description"
            required
            minLength={20}
            maxLength={3000}
            defaultValue={listing.description}
          />
          <span className="hint">At least 20 characters.</span>
        </div>
      </div>

      <div className="form-section">
        <div className="form-section-head">
          <h3>Photos</h3>
          <p>
            {listing.imageCount > 0
              ? `This listing has ${listing.imageCount} photo${listing.imageCount === 1 ? "" : "s"}. Leave this empty to keep them. Upload new photos only to replace all of them.`
              : "Up to 4 photos. The first photo becomes the cover."}
          </p>
        </div>
        <div className="field">
          <label htmlFor="edit-images" className="sr-only">
            Photos
          </label>
          <div className="filefield">
            <input
              id="edit-images"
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
          {pending ? "Saving…" : "Save and send for review"}
        </button>
        <Link className="btn" href="/dashboard">
          Cancel
        </Link>
        <span className="spacer" />
        <span className="hint">An admin checks every change before it goes live.</span>
      </div>
    </form>
  );
}
