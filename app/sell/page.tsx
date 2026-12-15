import Link from "next/link";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/lib/auth";
import { ListingForm } from "@/components/ListingForm";
import { ApplyToSellForm } from "@/components/ProfileForms";
import { Crumb, EmptyState, Panel } from "@/components/ui";
import { ShieldIcon } from "@/components/icons";
import { getActiveCategories } from "@/src/lib/categories";
import { verificationIsCurrent } from "@/src/lib/verification";

export const metadata: Metadata = { title: "Post a listing" };

export default async function SellPage() {
  const categories = await getActiveCategories();
  const user = await getCurrentUser();
  if (!user) redirect("/account");

  const blocked =
    user.role === "BUYER"
      ? "buyer"
      : !verificationIsCurrent(user.studentVerifiedAt, user.studentVerificationExpiresAt)
        ? "verify"
        : null;

  return (
    <div>
      <Crumb items={[{ label: "Marketplace", href: "/" }, { label: "Sell" }]} />

      <div className="page-head">
        <div>
          <span className="eyebrow">New listing</span>
          <h1>Post an item or service</h1>
          <p>Clear titles, honest condition notes and real photos sell faster. An admin checks each listing before it goes live.</p>
        </div>
      </div>

      {blocked === "buyer" ? (
        <div style={{ maxWidth: 640 }}>
          <Panel
            title="Apply to sell first"
            description="Your buyer account stays the same. You only add selling rights. Your saved items, chats and history do not change."
          >
            <ApplyToSellForm />
          </Panel>
        </div>
      ) : blocked === "verify" ? (
        <div style={{ maxWidth: 640 }}>
          <EmptyState
            icon={<ShieldIcon />}
            title="Verify your Student ID"
            description="Send a photo of your Student ID. An admin reviews it, usually within one working day. You can post once it is approved."
            action={
              <Link className="primary" href="/dashboard#verification">
                Go to Student ID verification
              </Link>
            }
          />
        </div>
      ) : (
        <ListingForm categories={categories} />
      )}
    </div>
  );
}
