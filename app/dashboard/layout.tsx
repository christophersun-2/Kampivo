import { redirect } from "next/navigation";
import { getCurrentUser } from "@/src/lib/auth";

/**
 * Sign-in gate for the account dashboard. It sits here, not only in the page,
 * so the check runs before the loading boundary. A guest then gets a real
 * 307 redirect instead of a page that renders empty first.
 */
export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  // An admin account has no buyer or seller dashboard.
  if (user.role === "ADMIN") redirect("/admin");
  return children;
}
