// Vercel serverless entry. vercel.json rewrites /trpc/*, /api/* and
// /app-storage/* here; the original URL is preserved, so Hono routes as usual.
import { handle } from "hono/vercel";
import { createApp } from "../server/_core/app";
import { initDb } from "../server/_core/db";

const app = createApp();
const handler = handle(app);

async function withDb(req: Request): Promise<Response> {
  await initDb();
  return handler(req);
}

export const GET = withDb;
export const POST = withDb;
export const PUT = withDb;
export const DELETE = withDb;
export const PATCH = withDb;
export const OPTIONS = withDb;
export const HEAD = withDb;
