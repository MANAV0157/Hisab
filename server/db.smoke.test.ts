import { describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import path from "node:path";
import { eq } from "drizzle-orm";
import * as schema from "../drizzle/schema";

// Proves the bundled migrations apply cleanly to a fresh embedded database and
// that the two starter people exist with no expenses.
describe("embedded database + migrations", () => {
  it("applies every migration and seeds Person 1 and Person 2", async () => {
    const client = new PGlite();
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle/migrations") });
    const people = await db.select().from(schema.persons);
    expect(people.map((p) => p.displayName)).toEqual(["Person 1", "Person 2"]);
    const rows = await db.select().from(schema.expenses).where(eq(schema.expenses.personId, people[0].id));
    expect(rows).toHaveLength(0);
    await client.close();
  });
});
