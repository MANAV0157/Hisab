// Database layer. Two drivers behind one Drizzle handle:
//  - DATABASE_URL set  -> node-postgres (Neon / Vercel Postgres / any Postgres)
//  - DATABASE_URL unset -> embedded Postgres (PGlite) in ./data/pgdata
//
// The drivers are imported dynamically so the Vercel bundle does not have to
// carry PGlite's 27 MB wasm when a real Postgres is configured.
import { readFileSync } from "node:fs";
import path from "node:path";
import type { PgliteDatabase } from "drizzle-orm/pglite";
import { sql } from "drizzle-orm";
import * as schema from "../../drizzle/schema";
import { env } from "./env";

// The PGlite handle type is used for both drivers: the query API is identical
// (Drizzle's Postgres dialect), and keeping one concrete type preserves full
// inference in server/db.ts and the routers.
export type AppDB = PgliteDatabase<typeof schema>;

let database: AppDB | undefined;
let closeFn: (() => Promise<void>) | undefined;
let initPromise: Promise<AppDB> | undefined;

/** Open (or create) the database and run any pending migrations. Idempotent. */
export async function initDb(): Promise<AppDB> {
  if (database) return database;
  if (initPromise) return initPromise;
  initPromise = (async () => {
    if (env.databaseUrl) {
      const { drizzle } = await import("drizzle-orm/node-postgres");
      const { Pool } = await import("pg");
      const pool = new Pool({
        connectionString: env.databaseUrl,
        max: 3,
        ssl: /localhost|127\.0\.0\.1/.test(env.databaseUrl) ? undefined : { rejectUnauthorized: false },
      });
      const db = drizzle(pool, { schema }) as unknown as AppDB;
      await runEmbeddedMigrations(db);
      database = db;
      closeFn = async () => {
        await pool.end();
      };
      return db;
    }
    const { PGlite } = await import("@electric-sql/pglite");
    const { drizzle } = await import("drizzle-orm/pglite");
    const { migrate } = await import("drizzle-orm/pglite/migrator");
    const { mkdirSync } = await import("node:fs");
    mkdirSync(path.join(env.dataDir, "pgdata"), { recursive: true });
    const client = new PGlite(path.join(env.dataDir, "pgdata"));
    await client.waitReady;
    const db = drizzle(client, { schema });
    await migrate(db, { migrationsFolder: path.resolve(process.cwd(), "drizzle/migrations") });
    database = db;
    closeFn = async () => {
      await client.close();
    };
    return db;
  })();
  return initPromise;
}

/** The Drizzle handle. `initDb()` must have been awaited first. */
export const db: AppDB = new Proxy({} as AppDB, {
  get(_t, prop) {
    if (!database) throw new Error("Database not initialised — call initDb() first.");
    return (database as unknown as Record<PropertyKey, unknown>)[prop];
  },
});

export async function closeDb(): Promise<void> {
  const c = closeFn;
  closeFn = undefined;
  database = undefined;
  initPromise = undefined;
  await c?.();
}

export { schema };
export type DB = AppDB;
export { isUniqueViolation } from "./db-errors";

/** Read a migration file's SQL (used by tests to build a throwaway database). */
export function readMigrationSql(file: string): string {
  return readFileSync(path.resolve(process.cwd(), "drizzle/migrations", file), "utf-8");
}

// ── migrations for a real Postgres ──────────────────────────────────────────
// The migration SQL is embedded at build time (server/migrations.generated.ts)
// because a serverless bundle has no drizzle/migrations folder on disk.
// Applied migrations are tracked in `hisab_migrations` (name primary key).
async function runEmbeddedMigrations(db: AppDB): Promise<void> {
  const { migrations } = await import("../migrations.generated");
  await db.execute(
    sql`create table if not exists "hisab_migrations" ("name" text primary key, "applied_at" timestamptz not null default now())`,
  );
  const applied = await db.execute(sql`select "name" from "hisab_migrations"`);
  const done = new Set<string>((applied.rows as { name: string }[]).map((r) => r.name));
  for (const m of migrations) {
    if (done.has(m.name)) continue;
    for (const stmt of m.sql.split("--> statement-breakpoint")) {
      const s = stmt.trim();
      if (!s) continue;
      await db.execute(sql.raw(s));
    }
    await db.execute(sql`insert into "hisab_migrations" ("name") values (${m.name}) on conflict do nothing`);
  }
}
