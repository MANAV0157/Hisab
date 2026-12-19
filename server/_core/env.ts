// Central env access for the Hisab app.
//
// Two ways to run:
//  - Local / standalone: no DATABASE_URL -> embedded Postgres (PGlite) in ./data
//    and receipt photos in ./data/uploads. `npm run dev` works with no .env.
//  - Vercel / any server: DATABASE_URL set (Neon, Vercel Postgres, ...) -> real
//    Postgres, and receipt photos are stored in the database too (serverless
//    filesystems are read-only and ephemeral).
import path from "node:path";

const isProd = process.env.NODE_ENV === "production";

export const env = {
  isProd,
  /** Postgres connection string. Empty -> embedded PGlite in ./data. */
  databaseUrl: process.env.DATABASE_URL ?? "",
  /** Folder that holds the database and uploaded photos (local mode only). */
  dataDir: path.resolve(process.cwd(), process.env.DATA_DIR ?? "data"),
  port: Number(process.env.PORT ?? 3000),
  apiPort: Number(process.env.API_PORT ?? 3001),
  appSlug: process.env.APP_SLUG ?? "hisab",
};
