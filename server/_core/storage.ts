// Receipt photo storage. Two backends:
//  - DATABASE_URL set  -> bytes live in Postgres table `app_files_data`
//    (Vercel's filesystem is read-only and ephemeral, so disk cannot be used).
//  - DATABASE_URL unset -> files live in ./data/uploads (local standalone).
// Either way a photo is served back at /app-storage/<key>.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { Context } from "hono";
import { and, eq, isNull, sql } from "drizzle-orm";
import { env } from "./env";
import { db } from "./db";
import { files } from "../../drizzle/schema";

export type StorageErrorCode = "not_found" | "forbidden" | "not_configured" | "failed";

export class StorageError extends Error {
  constructor(message: string, readonly code: StorageErrorCode) {
    super(message);
    this.name = "StorageError";
  }
}

export type FileRecord = typeof files.$inferSelect;

const useDb = () => Boolean(env.databaseUrl);
const UPLOAD_DIR = () => path.join(env.dataDir, "uploads");

function canonicalKey(relKey: string): string {
  const stripped = relKey.replace(/^\/+/, "");
  if (!stripped) throw new StorageError("empty storage key", "forbidden");
  // eslint-disable-next-line no-control-regex
  if (/[%\\\u0000-\u001f\u007f]/.test(stripped)) {
    throw new StorageError(`unsafe storage key: ${JSON.stringify(relKey)}`, "forbidden");
  }
  for (const segment of stripped.split("/")) {
    if (segment === "" || segment === "." || segment === "..") {
      throw new StorageError(`unsafe storage key: ${relKey}`, "forbidden");
    }
  }
  return stripped;
}

function filePath(key: string): string {
  return path.join(UPLOAD_DIR(), key);
}

function ensureDir(): void {
  mkdirSync(UPLOAD_DIR(), { recursive: true });
}

let _secret: Buffer | undefined;
function uploadTokenKey(): Buffer {
  if (_secret) return _secret;
  if (useDb()) {
    // Serverless: no writable disk. UPLOAD_SECRET if set, else derived from the
    // database URL so every instance of the deployment signs the same tokens.
    const raw = process.env.UPLOAD_SECRET || env.databaseUrl;
    _secret = createHash("sha256").update(raw).digest();
    return _secret;
  }
  const secretFile = path.join(env.dataDir, "upload-secret");
  ensureDir();
  if (!existsSync(secretFile)) {
    writeFileSync(secretFile, randomBytes(32).toString("hex"), { mode: 0o600 });
  }
  _secret = Buffer.from(readFileSync(secretFile, "utf-8").trim(), "hex");
  return _secret;
}

export function storageUploadToken(relKey: string): string {
  return createHmac("sha256", uploadTokenKey()).update(relKey).digest("base64url");
}

export function verifyStorageUploadToken(relKey: string, token: string): boolean {
  const want = Buffer.from(storageUploadToken(relKey));
  const got = Buffer.from(token);
  return want.length === got.length && timingSafeEqual(want, got);
}

/** Where the browser should PUT the bytes: our own server, with the token. */
export async function storagePutUrl(
  relKey: string,
  _contentType?: string,
): Promise<{ uploadUrl: string; publicPath: string }> {
  const key = canonicalKey(relKey);
  return {
    uploadUrl: `/api/upload/${key}?token=${encodeURIComponent(storageUploadToken(key))}`,
    publicPath: `/app-storage/${key}`,
  };
}

async function ensureDataTable(): Promise<void> {
  await db.execute(
    sql`create table if not exists "app_files_data" ("key" text primary key, "bytes" bytea not null)`,
  );
}

/** Write bytes received from the browser (PUT /api/upload/:key). */
export async function storageWrite(key: string, bytes: Uint8Array): Promise<void> {
  const k = canonicalKey(key);
  if (useDb()) {
    await ensureDataTable();
    await db.execute(
      sql`insert into "app_files_data" ("key", "bytes") values (${k}, ${Buffer.from(bytes)})
          on conflict ("key") do update set "bytes" = excluded."bytes"`,
    );
    return;
  }
  ensureDir();
  writeFileSync(filePath(k), bytes);
}

async function objectExists(key: string): Promise<boolean> {
  if (useDb()) {
    await ensureDataTable();
    const r = await db.execute(sql`select 1 from "app_files_data" where "key" = ${key} limit 1`);
    return (r.rows as unknown[]).length > 0;
  }
  return existsSync(filePath(key));
}

async function objectSize(key: string): Promise<number> {
  if (useDb()) {
    await ensureDataTable();
    const r = await db.execute(sql`select length("bytes")::int as n from "app_files_data" where "key" = ${key}`);
    const row = (r.rows as { n: number }[])[0];
    return row ? Number(row.n) : 0;
  }
  return statSync(filePath(key)).size;
}

/** Record an upload that has already landed in storage. */
export async function storageCommit(
  relKey: string,
  opts: { name?: string } = {},
): Promise<FileRecord> {
  const key = canonicalKey(relKey);
  if (!(await objectExists(key))) throw new StorageError(`no such object: ${key}`, "not_found");
  const size = await objectSize(key);
  const ext = path.extname(key).toLowerCase();
  const contentType =
    ext === ".png" ? "image/png"
    : ext === ".webp" ? "image/webp"
    : ext === ".gif" ? "image/gif"
    : ext === ".avif" ? "image/avif"
    : "image/jpeg";
  const values = {
    key,
    ownerId: null,
    name: opts.name ?? key.split("/").pop() ?? key,
    size,
    contentType,
  };
  const [row] = await db
    .insert(files)
    .values(values)
    .onConflictDoUpdate({
      target: files.key,
      set: { name: values.name, size: values.size, contentType: values.contentType },
      setWhere: isNull(files.ownerId),
    })
    .returning();
  if (!row) throw new StorageError(`key already owned by another user: ${key}`, "forbidden");
  return row;
}

export async function storageDeleteAnonymous(relKey: string): Promise<boolean> {
  const key = canonicalKey(relKey);
  const removed = await db
    .delete(files)
    .where(and(eq(files.key, key), isNull(files.ownerId)))
    .returning();
  if (removed.length === 0) return false;
  try {
    if (useDb()) {
      await ensureDataTable();
      await db.execute(sql`delete from "app_files_data" where "key" = ${key}`);
    } else {
      unlinkSync(filePath(key));
    }
  } catch {
    /* already gone */
  }
  return true;
}

function contentTypeFor(key: string): string {
  const ext = path.extname(key).toLowerCase();
  return ext === ".png" ? "image/png"
    : ext === ".webp" ? "image/webp"
    : ext === ".gif" ? "image/gif"
    : ext === ".avif" ? "image/avif"
    : "image/jpeg";
}

/** GET /app-storage/* — stream the stored photo back. */
export async function serveAppStorage(c: Context): Promise<Response> {
  const raw = c.req.path.replace(/^\/app-storage\//, "");
  try {
    const key = canonicalKey(decodeURIComponent(raw));
    let bytes: Uint8Array;
    if (useDb()) {
      await ensureDataTable();
      const r = await db.execute(sql`select "bytes" from "app_files_data" where "key" = ${key} limit 1`);
      const row = (r.rows as { bytes: Uint8Array | Buffer }[])[0];
      if (!row) return c.text("Not found", 404);
      bytes = new Uint8Array(row.bytes);
    } else {
      const p = filePath(key);
      if (!existsSync(p)) return c.text("Not found", 404);
      bytes = new Uint8Array(readFileSync(p));
    }
    return new Response(bytes as unknown as BodyInit, {
      status: 200,
      headers: { "content-type": contentTypeFor(key), "cache-control": "private, max-age=3600" },
    });
  } catch {
    return c.text("Not found", 404);
  }
}
