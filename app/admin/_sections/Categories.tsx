import { count, eq } from "drizzle-orm";
import { db } from "@/src/lib/db";
import { listings } from "@/src/db/schema";
import { getManagedCategories } from "@/src/lib/categories";
import { createCategoryAction, toggleCategoryActiveAction, updateCategoryAction } from "@/app/actions/admin";
import { ActionForm } from "@/components/admin/ActionForm";
import { statusClass, statusText } from "@/app/admin/_lib/status";

export async function CategoriesSection() {
  const [all, counts] = await Promise.all([
    getManagedCategories(),
    db.select({ key: listings.category, value: count() }).from(listings).groupBy(listings.category),
  ]);
  const countByKey = new Map(counts.map((row) => [row.key as string, row.value]));

  return (
    <>
      <p className="admin-result">
        A hidden category keeps its old listings, but sellers cannot pick it for a new listing. The
        category key never changes, so old listings keep working.
      </p>
      <div className="table-card" style={{ padding: 18, marginBottom: 16 }}>
        <h2 style={{ fontSize: 15, marginBottom: 12 }}>Add a new category</h2>
        <ActionForm action={createCategoryAction} label="Create category" variant="primary" align="start">
          <input name="label" placeholder="Category name, e.g. Musical Instruments" required minLength={2} maxLength={60} aria-label="New category name" style={{ minWidth: 240 }} />
          <input name="sortOrder" defaultValue={100} required inputMode="numeric" aria-label="Sort order" style={{ width: 90 }} />
          <select name="isActive" defaultValue="true" aria-label="Show now">
            <option value="true">Shown</option>
            <option value="false">Hidden</option>
          </select>
        </ActionForm>
        <p className="muted" style={{ fontSize: 12, marginTop: 8 }}>
          The key is made from the name (for example MUSICAL_INSTRUMENTS). You cannot change the key later.
        </p>
      </div>
      <div className="table-card">
        <div className="table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Category</th>
                <th className="num">Listings</th>
                <th>Name</th>
                <th>Sort order</th>
                <th>Status</th>
                <th className="actions">Action</th>
              </tr>
            </thead>
            <tbody>
              {all.map((category) => (
                <tr key={category.key}>
                  <td data-label="Category">
                    <div className="cell-main">
                      <span>{category.label}</span>
                      <small className="wrap-text">{category.key}</small>
                    </div>
                  </td>
                  <td data-label="Listings" className="num">
                    {countByKey.get(category.key) ?? 0}
                  </td>
                  <td data-label="Name" colSpan={3}>
                    <ActionForm action={updateCategoryAction} fields={{ key: category.key }} label="Save" align="start">
                      <input name="label" defaultValue={category.label} required minLength={2} maxLength={60} aria-label={`Name for ${category.key}`} />
                      <input name="sortOrder" defaultValue={category.sortOrder} required inputMode="numeric" aria-label={`Sort order for ${category.key}`} style={{ width: 72 }} />
                      <select name="isActive" defaultValue={category.isActive ? "true" : "false"} aria-label={`State for ${category.key}`}>
                        <option value="true">Shown</option>
                        <option value="false">Hidden</option>
                      </select>
                    </ActionForm>
                  </td>
                  <td data-label="Status">
                    <span className={statusClass(category.isActive ? "ACTIVE" : "PAUSED")}>
                      {category.isActive ? statusText("ACTIVE") : "Hidden"}
                    </span>
                  </td>
                  <td data-label="Action" className="actions">
                    <ActionForm
                      action={toggleCategoryActiveAction}
                      fields={{ key: category.key }}
                      label={category.isActive ? "Hide" : "Show"}
                      confirm={
                        category.isActive
                          ? {
                              title: "Hide this category?",
                              body: `“${category.label}” stops appearing when sellers post a new listing. Existing listings keep their category.`,
                              confirmLabel: "Hide category",
                            }
                          : undefined
                      }
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
