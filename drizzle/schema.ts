import { pgTable, uuid, text, timestamp, index, bigint, integer, boolean, uniqueIndex } from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

// ──────────────────────────────────────────────────────────────────────────────
// SYSTEM TABLE — managed by the scaffold. The Agent MUST NOT redefine or drop
// the auth columns here; it only ADDS business tables below (DESIGN §5.1).
// ──────────────────────────────────────────────────────────────────────────────
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash"), // null for SSO-linked users (future)
  name: text("name"),
  role: text("role").notNull().default("user"), // 'user' | 'admin'
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// SYSTEM TABLE — managed by the scaffold, written by server/_core/storage.ts.
export const files = pgTable(
  "files",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    key: text("key").notNull().unique(),
    ownerId: uuid("owner_id").references(() => users.id, { onDelete: "set null" }),
    name: text("name").notNull(),
    size: bigint("size", { mode: "number" }).notNull(),
    contentType: text("content_type"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("files_owner_idx").on(t.ownerId), index("files_created_idx").on(t.createdAt)],
);

// ──────────────────────────────────────────────────────────────────────────────
// BUSINESS TABLES — Hisab
//
// No accounts: `person_id` is the partition key that keeps each person's data
// completely separate. Every query filters on it. Money is stored as integer
// PAISE (₹1 = 100) so totals never drift.
// ──────────────────────────────────────────────────────────────────────────────

/** People are added and removed freely by the user — there is no fixed list. */
export const persons = pgTable("persons", {
  id: uuid("id").primaryKey().defaultRandom(),
  displayName: text("display_name").notNull(),
  projectName: text("project_name").notNull().default(""),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Categories are created freely by the user — there is no fixed list. */
export const categories = pgTable(
  "categories",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("categories_person_idx").on(t.personId),
    // Case-insensitive uniqueness per person: "Cement" and "cement" are one category.
    uniqueIndex("categories_person_name_uq").on(t.personId, sql`lower(${t.name})`),
  ],
);

/** Every expense is its own row — the same name may repeat under a category. */
export const expenses = pgTable(
  "expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    personId: uuid("person_id")
      .notNull()
      .references(() => persons.id, { onDelete: "cascade" }),
    categoryId: uuid("category_id")
      .notNull()
      .references(() => categories.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    amountPaise: integer("amount_paise").notNull(),
    // An ADVANCE payment is money paid up front (to a contractor, a shop, a
    // supplier) before the work or material is delivered. It is still real
    // money spent, so it counts in the grand total — but it is reported
    // SEPARATELY on the dashboard and in the PDF, because it is not a
    // completed purchase yet.
    isAdvance: boolean("is_advance").notNull().default(false),
    // Optional photo of the bill / receipt, stored in app storage. `imageKey`
    // is the storage key (served at /app-storage/<key>); `imageToken` is the
    // upload capability that lets the uploader remove the file again.
    imageKey: text("image_key"),
    imageToken: text("image_token"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("expenses_person_idx").on(t.personId),
    index("expenses_category_idx").on(t.categoryId),
  ],
);
