import Link from "next/link";
import { CheckIcon, PhotoIcon, PinIcon } from "@/components/icons";
import {
  formatNaira,
  categoryLabelFor,
  CONDITION_LABELS,
  type CategoryKey,
  type ConditionKey,
} from "@/src/lib/format";

export type CategoryOption = { key: string; label: string };

export type CardListing = {
  id: string;
  title: string;
  priceKobo: number;
  category: CategoryKey;
  categoryLabel?: string;
  condition: ConditionKey;
  location: string;
  imageKey: string | null;
  sellerName: string;
  sellerVerified?: boolean;
  campusName: string | null;
};

export function ListingCard({ listing }: { listing: CardListing }) {
  const initial = listing.sellerName.trim().slice(0, 1).toUpperCase();

  return (
    <article className="product">
      <div className="photo">
        {listing.imageKey ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`/api/files/${listing.imageKey}`} alt={listing.title} loading="lazy" />
        ) : (
          <div className="placeholder">
            <PhotoIcon />
            <span>{listing.categoryLabel ?? categoryLabelFor(listing.category)}</span>
          </div>
        )}
        <span className="photo-badge">{CONDITION_LABELS[listing.condition]}</span>
      </div>
      <div className="pbody">
        <div className="price">{formatNaira(listing.priceKobo)}</div>
        <h3 className="pname">
          <Link href={`/listing/${listing.id}`}>{listing.title}</Link>
        </h3>
        <div className="meta">
          <PinIcon />
          <span>
            {listing.location}
            {listing.campusName ? ` · ${listing.campusName}` : ""}
          </span>
        </div>
        <div className="pfoot">
          <span className="profile-avatar">{initial}</span>
          <span>{listing.sellerName}</span>
          {listing.sellerVerified && (
            <span className="verified" aria-label="Student ID verified" title="Student ID verified">
              <CheckIcon />
            </span>
          )}
        </div>
      </div>
    </article>
  );
}
