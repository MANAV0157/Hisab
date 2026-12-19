// ── AGENT-OWNED: business data-access ────────────────────────────────────────
// Hisab. No accounts: `personId` partitions every row, and EVERY query below
// filters on it, so different people's data can never mix. Money is integer
// paise; totals are computed in SQL, never stored.
import { and, asc, desc, eq, sql } from "drizzle-orm";
import { db } from "./_core/db";
import { categories, expenses, persons } from "../drizzle/schema";

// ── persons ──────────────────────────────────────────────────────────────────

export async function listPersons() {
  return db.select().from(persons).orderBy(asc(persons.createdAt));
}

export async function getPerson(personId: string) {
  const [row] = await db.select().from(persons).where(eq(persons.id, personId)).limit(1);
  return row ?? null;
}

export async function createPerson(displayName: string) {
  const [row] = await db.insert(persons).values({ displayName }).returning();
  return row;
}

export async function updatePerson(
  personId: string,
  patch: { displayName?: string; projectName?: string },
) {
  const [row] = await db
    .update(persons)
    .set({ ...patch, updatedAt: new Date() })
    .where(eq(persons.id, personId))
    .returning();
  return row ?? null;
}

/** Deleting a person deletes their categories and expenses too (FK CASCADE). */
export async function deletePerson(personId: string) {
  const [row] = await db.delete(persons).where(eq(persons.id, personId)).returning();
  return row ?? null;
}

// ── categories ───────────────────────────────────────────────────────────────

export async function listCategories(personId: string) {
  return db
    .select()
    .from(categories)
    .where(eq(categories.personId, personId))
    .orderBy(asc(categories.createdAt));
}

export async function getCategory(personId: string, id: string) {
  const [row] = await db
    .select()
    .from(categories)
    .where(and(eq(categories.id, id), eq(categories.personId, personId)))
    .limit(1);
  return row ?? null;
}

export async function createCategory(personId: string, name: string) {
  const [row] = await db.insert(categories).values({ personId, name }).returning();
  return row;
}

export async function renameCategory(personId: string, id: string, name: string) {
  const [row] = await db
    .update(categories)
    .set({ name, updatedAt: new Date() })
    .where(and(eq(categories.id, id), eq(categories.personId, personId)))
    .returning();
  return row ?? null;
}

export async function deleteCategory(personId: string, id: string) {
  const [row] = await db
    .delete(categories)
    .where(and(eq(categories.id, id), eq(categories.personId, personId)))
    .returning();
  return row ?? null;
}

// ── expenses ─────────────────────────────────────────────────────────────────

export async function listExpenses(personId: string) {
  return db
    .select()
    .from(expenses)
    .where(eq(expenses.personId, personId))
    .orderBy(desc(expenses.createdAt));
}

export async function createExpense(input: {
  personId: string;
  categoryId: string;
  name: string;
  amountPaise: number;
  isAdvance?: boolean;
  imageKey?: string | null;
  imageToken?: string | null;
}) {
  const [row] = await db
    .insert(expenses)
    .values({
      personId: input.personId,
      categoryId: input.categoryId,
      name: input.name,
      amountPaise: input.amountPaise,
      isAdvance: input.isAdvance ?? false,
      imageKey: input.imageKey ?? null,
      imageToken: input.imageToken ?? null,
    })
    .returning();
  return row;
}

export async function updateExpense(
  personId: string,
  id: string,
  patch: {
    name?: string;
    amountPaise?: number;
    categoryId?: string;
    isAdvance?: boolean;
    imageKey?: string | null;
    imageToken?: string | null;
  },
) {
  const [row] = await db
    .update(expenses)
    .set({ ...patch, updatedAt: new Date() })
    .where(and(eq(expenses.id, id), eq(expenses.personId, personId)))
    .returning();
  return row ?? null;
}

export async function deleteExpense(personId: string, id: string) {
  const [row] = await db
    .delete(expenses)
    .where(and(eq(expenses.id, id), eq(expenses.personId, personId)))
    .returning();
  return row ?? null;
}

// ── derived totals (computed in SQL, never stored) ───────────────────────────

export type CategorySummary = {
  id: string;
  name: string;
  totalPaise: number;
  expenseCount: number;
  /** The part of `totalPaise` that was paid as an ADVANCE. */
  advancePaise: number;
  advanceCount: number;
  /** The part that was a normal (completed) purchase. */
  regularPaise: number;
  regularCount: number;
};

export type PersonSummary = {
  personId: string;
  displayName: string;
  projectName: string;
  totalExpenses: number;
  totalCategories: number;
  grandTotalPaise: number;
  /** Advance payments, reported separately but still inside the grand total. */
  advanceTotalPaise: number;
  advanceCount: number;
  regularTotalPaise: number;
  regularCount: number;
  categories: CategorySummary[];
};

/** One round trip: the person row, every category with its SUM/COUNT, and the
 *  grand total. LEFT JOIN so a category with no expenses still appears (0). */
export async function getPersonSummary(personId: string): Promise<PersonSummary | null> {
  const person = await getPerson(personId);
  if (!person) return null;

  const rows = await db
    .select({
      id: categories.id,
      name: categories.name,
      totalPaise: sql<number>`coalesce(sum(${expenses.amountPaise}), 0)::int`,
      expenseCount: sql<number>`count(${expenses.id})::int`,
      advancePaise: sql<number>`coalesce(sum(case when ${expenses.isAdvance} then ${expenses.amountPaise} else 0 end), 0)::int`,
      advanceCount: sql<number>`count(case when ${expenses.isAdvance} then 1 end)::int`,
    })
    .from(categories)
    .leftJoin(expenses, eq(expenses.categoryId, categories.id))
    .where(eq(categories.personId, personId))
    .groupBy(categories.id, categories.name, categories.createdAt)
    .orderBy(asc(categories.createdAt));

  const totalExpenses = rows.reduce((n, r) => n + Number(r.expenseCount), 0);
  const grandTotalPaise = rows.reduce((n, r) => n + Number(r.totalPaise), 0);
  const advanceTotalPaise = rows.reduce((n, r) => n + Number(r.advancePaise), 0);
  const advanceCount = rows.reduce((n, r) => n + Number(r.advanceCount), 0);

  return {
    personId,
    displayName: person.displayName,
    projectName: person.projectName,
    totalExpenses,
    totalCategories: rows.length,
    grandTotalPaise,
    advanceTotalPaise,
    advanceCount,
    regularTotalPaise: grandTotalPaise - advanceTotalPaise,
    regularCount: totalExpenses - advanceCount,
    categories: rows.map((r) => {
      const advancePaise = Number(r.advancePaise);
      const advanceCount = Number(r.advanceCount);
      return {
        id: r.id,
        name: r.name,
        totalPaise: Number(r.totalPaise),
        expenseCount: Number(r.expenseCount),
        advancePaise,
        advanceCount,
        regularPaise: Number(r.totalPaise) - advancePaise,
        regularCount: Number(r.expenseCount) - advanceCount,
      };
    }),
  };
}

/** Every person with their grand total, for the selection screen. */
export async function getOverview() {
  const people = await listPersons();
  const totals = await db
    .select({
      personId: expenses.personId,
      total: sql<number>`coalesce(sum(${expenses.amountPaise}), 0)::int`,
    })
    .from(expenses)
    .groupBy(expenses.personId);
  const byId = new Map(totals.map((t) => [t.personId, Number(t.total)]));
  return people.map((p) => ({
    id: p.id,
    displayName: p.displayName,
    projectName: p.projectName,
    grandTotalPaise: byId.get(p.id) ?? 0,
  }));
}
