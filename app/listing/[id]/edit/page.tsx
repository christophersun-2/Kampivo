import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { count, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { listingImages, listings } from "@/src/db/schema";
import { getCurrentUser } from "@/src/lib/auth";
import { ListingEditForm } from "@/components/ListingEditForm";
import { Crumb, EmptyState } from "@/components/ui";
import { getManagedCategories } from "@/src/lib/categories";

export const metadata: Metadata = { title: "Edit listing" };

type PageProps = { params: Promise<{ id: string }> };

export default async function EditListingPage({ params }: PageProps) {
  const { id } = await params;
  const user = await getCurrentUser();
  if (!user) redirect("/account");

  const rows = await db
    .select()
    .from(listings)
    .where(eq(listings.id, id))
    .limit(1);
  const listing = rows[0];
  if (!listing || listing.sellerId !== user.id) notFound();
  if (listing.status === "REMOVED" || listing.status === "SOLD") notFound();

  const managed = await getManagedCategories();
  const editCategories = managed.filter((c) => c.isActive || c.key === listing.category).map((c) => ({ key: c.key, label: c.label }));
  const [imageCountRow] = await db
    .select({ value: count() })
    .from(listingImages)
    .where(eq(listingImages.listingId, id));

  return (
    <div>
      <Crumb
        items={[
          { label: "Marketplace", href: "/" },
          { label: "My account", href: "/dashboard" },
          { label: "Edit listing" },
        ]}
      />

      <div className="page-head">
        <div>
          <span className="eyebrow">Your listing</span>
          <h1>Edit listing</h1>
          <p>
            Saving sends this listing back for admin review. It stays hidden until an admin approves
            the changes.
          </p>
        </div>
      </div>

      {listing.status === "REJECTED" && listing.rejectionNote && (
        <EmptyState
          title="Why it was not approved"
          description={listing.rejectionNote}
        />
      )}

      <ListingEditForm
        categories={editCategories}
        listing={{
          id: listing.id,
          title: listing.title,
          description: listing.description,
          priceNaira: Math.round(listing.priceKobo / 100),
          category: listing.category,
          condition: listing.condition,
          location: listing.location,
          imageCount: Number(imageCountRow?.value ?? 0),
          quantity: listing.quantity,
          expiresAt: listing.expiresAt ? listing.expiresAt.toISOString() : null,
        }}
      />
    </div>
  );
}
