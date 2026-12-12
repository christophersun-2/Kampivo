import "./load-env";
import { eq } from "drizzle-orm";
import { db } from "./index";
import {
  campuses,
  users,
  categories,
  adminAuditLog,
} from "./schema";
import { hashPassword, newId } from "../lib/crypto";

/*
 * Production seed. This creates only what a live launch needs:
 * - the three launch campuses (UNIPORT and RSU open, IAUE closed until
 *   the owner opens it in Admin > Universities)
 * - the six marketplace categories
 * - one super admin, from BOOTSTRAP_ADMIN_EMAIL / BOOTSTRAP_ADMIN_PASSWORD
 *
 * It creates no demo students and no demo listings. The owner must set a
 * real BOOTSTRAP_ADMIN_PASSWORD in .env before running this. If the
 * password still says "change-this-password", the seed refuses to run.
 */
const SEED_CATEGORIES = [
  { key: "ELECTRONICS", label: "Electronics", sortOrder: 10 },
  { key: "BOOKS", label: "Books", sortOrder: 20 },
  { key: "FASHION", label: "Fashion", sortOrder: 30 },
  { key: "HOME_LIVING", label: "Home & Living", sortOrder: 40 },
  { key: "CAMPUS_ESSENTIALS", label: "Campus Essentials", sortOrder: 50 },
  { key: "SERVICES", label: "Services", sortOrder: 60 },
];

async function main() {
  console.log("Seeding Kampivo for launch…");

  const adminPassword = process.env.BOOTSTRAP_ADMIN_PASSWORD || "";
  if (!adminPassword || adminPassword === "change-this-password" || adminPassword.length < 10) {
    console.error("Refusing to seed. Set a real BOOTSTRAP_ADMIN_PASSWORD (10+ characters) in .env first.");
    process.exit(1);
  }

  // Campuses. Only UNIPORT is live for the soft launch.
  const campusSeed = [
    { name: "UNIPORT", slug: "uniport", institution: "University of Port Harcourt", city: "Port Harcourt", state: "Rivers", isActive: true },
    { name: "RSU", slug: "rsu", institution: "Rivers State University", city: "Port Harcourt", state: "Rivers", isActive: true },
    { name: "IAUE", slug: "iaue", institution: "Ignatius Ajuru University of Education", city: "Port Harcourt", state: "Rivers", isActive: false },
  ];

  for (const c of campusSeed) {
    const existing = await db.select().from(campuses).where(eq(campuses.slug, c.slug)).limit(1);
    if (!existing.length) {
      await db.insert(campuses).values({ id: newId(), ...c });
    } else {
      await db.update(campuses).set({ isActive: c.isActive }).where(eq(campuses.slug, c.slug));
    }
  }

  // Categories. Existing rows keep their label; nothing is deleted.
  for (const c of SEED_CATEGORIES) {
    const existingCat = await db.select({ id: categories.id }).from(categories).where(eq(categories.key, c.key)).limit(1);
    if (!existingCat.length) {
      await db.insert(categories).values({ id: newId(), ...c, isActive: true });
    }
  }

  const campusRows = await db.select().from(campuses);
  const uniport = campusRows.find((c) => c.slug === "uniport")!;

  // Bootstrap super admin from env.
  const adminEmail = (process.env.BOOTSTRAP_ADMIN_EMAIL || "admin@example.com").toLowerCase();
  const adminExisting = await db.select().from(users).where(eq(users.email, adminEmail)).limit(1);
  let adminId = adminExisting[0]?.id;
  if (!adminId) {
    adminId = newId();
    await db.insert(users).values({
      id: adminId,
      email: adminEmail,
      passwordHash: hashPassword(adminPassword),
      fullName: "Kampivo Owner",
      role: "ADMIN",
      adminRole: "SUPER_ADMIN",
      campusId: uniport.id,
    });
    await db.insert(adminAuditLog).values({
      id: newId(),
      actorId: null,
      action: "Bootstrap super admin created",
      targetType: "user",
      targetId: adminId,
    });
    console.log(`Admin created: ${adminEmail}`);
  } else {
    console.log("Admin already exists, left unchanged.");
  }

  console.log("Seed done. No demo accounts or listings were created.");
  console.log(`Admin: ${adminEmail}`);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
