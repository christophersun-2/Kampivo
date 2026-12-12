import { redirect } from "next/navigation";
import { getCurrentUser, isAdmin } from "@/src/lib/auth";

/**
 * Admin gate for the whole admin segment. It sits here, not only in the page,
 * so the check runs before the loading boundary. A guest then gets a real
 * 307 redirect instead of a page that renders empty first.
 */
export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await getCurrentUser();
  if (!user) redirect("/account");
  if (!isAdmin(user)) redirect("/");
  return children;
}
