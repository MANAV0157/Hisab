// ── AGENT-OWNED: tRPC API surface ────────────────────────────────────────────
// Compose the app's procedures here. Keep them thin: validate input with zod,
// call server/db.ts for data and server/services/* for external integrations.
// This app ships WITHOUT user accounts: use publicProcedure only.
import { z } from "zod";
import { TRPCError } from "@trpc/server";
import { router, publicProcedure } from "./_core/trpc";
import { authProvider, registerLocalUser, AuthError, EmailTakenError } from "./_core/auth";
import {
  storageCommit,
  storageDeleteAnonymous,
  storagePutUrl,
  storageUploadToken,
  storageWrite,
  verifyStorageUploadToken,
  StorageError,
} from "./_core/storage";
import { isUniqueViolation } from "./_core/db";
import * as q from "./db";

const authRouter = router({
  me: publicProcedure.query(({ ctx }) => ctx.user),

  signup: publicProcedure
    .input(z.object({ email: z.email(), password: z.string().min(8).max(1024), name: z.string().max(200).optional() }))
    .mutation(async ({ ctx, input }) => {
      try {
        const user = await registerLocalUser(input.email, input.password, input.name);
        await authProvider().login(ctx.c, input.email, input.password);
        return user;
      } catch (e: unknown) {
        if (e instanceof EmailTakenError) throw new TRPCError({ code: "CONFLICT", message: e.message });
        throw e;
      }
    }),

  login: publicProcedure
    .input(z.object({ email: z.email(), password: z.string().max(1024) }))
    .mutation(async ({ ctx, input }) => {
      try {
        return await authProvider().login(ctx.c, input.email, input.password);
      } catch (e) {
        if (e instanceof AuthError) throw new TRPCError({ code: "UNAUTHORIZED", message: e.message });
        throw e;
      }
    }),

  logout: publicProcedure.mutation(async ({ ctx }) => {
    await authProvider().logout(ctx.c);
    return { ok: true };
  }),
});

// Sanitize a caller-supplied filename down to a safe key BASENAME.
export function sanitizeBasename(name: string): string {
  const last = name.split(/[/\\]/).pop() ?? "";
  const dot = last.lastIndexOf(".");
  const rawStem = dot > 0 ? last.slice(0, dot) : last;
  const rawExt = dot > 0 ? last.slice(dot + 1) : "";
  const stem =
    rawStem.replace(/[^A-Za-z0-9._-]/g, "").replace(/^\.+/, "") || "upload";
  const ext = rawExt.replace(/[^A-Za-z0-9]/g, "").slice(0, 10);
  return ext ? `${stem}.${ext}` : stem;
}

function requireUploadToken(key: string, token: string): void {
  if (!verifyStorageUploadToken(key, token)) {
    throw new TRPCError({ code: "FORBIDDEN", message: "that upload does not belong to you" });
  }
}

const filesRouter = router({
  uploadUrl: publicProcedure
    .input(z.object({ name: z.string().min(1).max(255), contentType: z.string().min(1).max(255) }))
    .mutation(async ({ input }) => {
      const key = `${crypto.randomUUID()}-${sanitizeBasename(input.name)}`;
      try {
        const { uploadUrl, publicPath } = await storagePutUrl(key, input.contentType);
        return { key, uploadUrl, publicPath, uploadToken: storageUploadToken(key) };
      } catch (e) {
        if (e instanceof StorageError && e.code === "failed") {
          throw new TRPCError({
            code: "BAD_REQUEST",
            message:
              "upload rejected by storage — check contentType is on the platform's whitelist " +
              "(see AGENT.md: png/jpeg/gif/webp/avif, pdf, text/plain, csv, json, mpeg/wav audio, mp4/webm video)",
          });
        }
        throw e;
      }
    }),

  commit: publicProcedure
    .input(z.object({ key: z.string().min(1).max(512), name: z.string().min(1).max(255), uploadToken: z.string().min(1).max(64) }))
    .mutation(async ({ input }) => {
      requireUploadToken(input.key, input.uploadToken);
      try {
        return await storageCommit(input.key, { name: input.name });
      } catch (e) {
        if (e instanceof StorageError && e.code === "not_found") {
          throw new TRPCError({ code: "NOT_FOUND", message: "upload not found — did the PUT succeed?" });
        }
        if (e instanceof StorageError && e.code === "forbidden") {
          throw new TRPCError({ code: "FORBIDDEN", message: "that upload cannot be committed" });
        }
        throw e;
      }
    }),

  remove: publicProcedure
    .input(z.object({ key: z.string().min(1).max(512), uploadToken: z.string().min(1).max(64) }))
    .mutation(async ({ input }) => {
      requireUploadToken(input.key, input.uploadToken);
      try {
        return await storageDeleteAnonymous(input.key);
      } catch (e) {
        if (e instanceof StorageError && e.code === "forbidden") {
          throw new TRPCError({ code: "BAD_REQUEST", message: "malformed key" });
        }
        throw e;
      }
    }),

  /** Server-side upload fallback: some browsers/networks cannot PUT straight to
   *  object storage (CORS / egress). The client sends the image as base64 and
   *  the server performs the same three steps (put-url → PUT → commit). */
  upload: publicProcedure
    .input(
      z.object({
        name: z.string().min(1).max(255),
        contentType: z.string().min(1).max(255),
        dataBase64: z.string().min(1).max(8_000_000),
      }),
    )
    .mutation(async ({ input }) => {
      const key = `${crypto.randomUUID()}-${sanitizeBasename(input.name)}`;
      const bytes = Buffer.from(input.dataBase64, "base64");
      await storageWrite(key, new Uint8Array(bytes));
      const token = storageUploadToken(key);
      await storageCommit(key, { name: input.name });
      return { key, uploadToken: token, publicPath: `/app-storage/${key}` };
    }),
});

// ── Hisab ────────────────────────────────────────────────────────────────────
// No accounts: every procedure is public, and every one takes an explicit
// `personId` (a person's uuid). That id is the ONLY thing separating people's
// datasets — it is passed into every query, so a request for one person can
// never read or write another person's rows.

const personIdSchema = z.uuid();

/** Money arrives as rupees (what the user types) and is stored as integer
 *  paise. Rounded to the nearest paisa so 12.345 does not silently truncate. */
const rupeesSchema = z
  .number()
  .finite()
  .positive("Amount must be greater than zero")
  .max(1_000_000_000, "Amount is too large");

function toPaise(rupees: number): number {
  return Math.round(rupees * 100);
}

/** A duplicate category name is a user mistake, not a server fault: the unique
 *  index on (person_id, lower(name)) rejects it, and Drizzle hides the driver
 *  error behind a "Failed query" wrapper — so read it with isUniqueViolation. */
function rethrowCategoryConflict(e: unknown): never {
  if (isUniqueViolation(e, "categories_person_name_uq")) {
    throw new TRPCError({ code: "CONFLICT", message: "That category already exists for this person." });
  }
  throw e;
}

/** Best-effort removal of an expense's stored photo. Never fails the caller:
 *  the row is already gone, and an orphaned object is harmless. */
async function removeStoredImage(key: string | null | undefined, token: string | null | undefined) {
  if (!key || !token) return;
  try {
    await storageDeleteAnonymous(key);
  } catch {
    /* ignore */
  }
}

const gharRouter = router({
  /** Every person + their grand total, for the selection screen. */
  overview: publicProcedure.query(() => q.getOverview()),

  /** Everything one person's dashboard needs, in one call. */
  summary: publicProcedure
    .input(z.object({ personId: personIdSchema }))
    .query(async ({ input }) => {
      const summary = await q.getPersonSummary(input.personId);
      if (!summary) throw new TRPCError({ code: "NOT_FOUND", message: "That person does not exist." });
      return summary;
    }),

  /** Every expense of one person, newest first (used by the report + lists). */
  expenses: publicProcedure
    .input(z.object({ personId: personIdSchema }))
    .query(({ input }) => q.listExpenses(input.personId)),

  createPerson: publicProcedure
    .input(z.object({ displayName: z.string().trim().min(1, "Name is required").max(80) }))
    .mutation(({ input }) => q.createPerson(input.displayName)),

  updatePerson: publicProcedure
    .input(
      z.object({
        personId: personIdSchema,
        displayName: z.string().trim().min(1, "Name is required").max(80).optional(),
        projectName: z.string().max(200).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      const row = await q.updatePerson(input.personId, {
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
        ...(input.projectName !== undefined ? { projectName: input.projectName.trim() } : {}),
      });
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That person does not exist." });
      return row;
    }),

  /** Deleting a person deletes their categories, expenses and photos too. */
  deletePerson: publicProcedure
    .input(z.object({ personId: personIdSchema }))
    .mutation(async ({ input }) => {
      const rows = await q.listExpenses(input.personId);
      const row = await q.deletePerson(input.personId);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That person does not exist." });
      await Promise.all(rows.map((r) => removeStoredImage(r.imageKey, r.imageToken)));
      return row;
    }),

  createCategory: publicProcedure
    .input(z.object({ personId: personIdSchema, name: z.string().trim().min(1, "Category name is required").max(80) }))
    .mutation(async ({ input }) => {
      try {
        return await q.createCategory(input.personId, input.name);
      } catch (e) {
        rethrowCategoryConflict(e);
      }
    }),

  renameCategory: publicProcedure
    .input(
      z.object({
        personId: personIdSchema,
        id: z.uuid(),
        name: z.string().trim().min(1, "Category name is required").max(80),
      }),
    )
    .mutation(async ({ input }) => {
      try {
        const row = await q.renameCategory(input.personId, input.id, input.name);
        if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That category no longer exists." });
        return row;
      } catch (e) {
        if (e instanceof TRPCError) throw e;
        rethrowCategoryConflict(e);
      }
    }),

  /** Deleting a category deletes its expenses too (FK ON DELETE CASCADE). */
  deleteCategory: publicProcedure
    .input(z.object({ personId: personIdSchema, id: z.uuid() }))
    .mutation(async ({ input }) => {
      const rows = await q.listExpenses(input.personId);
      const row = await q.deleteCategory(input.personId, input.id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That category no longer exists." });
      await Promise.all(
        rows.filter((r) => r.categoryId === input.id).map((r) => removeStoredImage(r.imageKey, r.imageToken)),
      );
      return row;
    }),

  createExpense: publicProcedure
    .input(
      z.object({
        personId: personIdSchema,
        categoryId: z.uuid(),
        name: z.string().trim().min(1, "Expense name is required").max(120),
        amountRupees: rupeesSchema,
        isAdvance: z.boolean().optional(),
        imageKey: z.string().min(1).max(512).optional(),
        imageToken: z.string().min(1).max(64).optional(),
      }),
    )
    .mutation(async ({ input }) => {
      // The category must belong to THIS person — otherwise a crafted request
      // could file an expense into another person's category.
      const category = await q.getCategory(input.personId, input.categoryId);
      if (!category) throw new TRPCError({ code: "NOT_FOUND", message: "That category no longer exists." });
      return q.createExpense({
        personId: input.personId,
        categoryId: input.categoryId,
        name: input.name,
        amountPaise: toPaise(input.amountRupees),
        isAdvance: input.isAdvance ?? false,
        imageKey: input.imageKey ?? null,
        imageToken: input.imageToken ?? null,
      });
    }),

  updateExpense: publicProcedure
    .input(
      z.object({
        personId: personIdSchema,
        id: z.uuid(),
        name: z.string().trim().min(1, "Expense name is required").max(120).optional(),
        amountRupees: rupeesSchema.optional(),
        categoryId: z.uuid().optional(),
        isAdvance: z.boolean().optional(),
        /** Pass a new key to replace the photo, or null to remove it. */
        imageKey: z.string().min(1).max(512).nullable().optional(),
        imageToken: z.string().min(1).max(64).nullable().optional(),
      }),
    )
    .mutation(async ({ input }) => {
      if (input.categoryId) {
        const category = await q.getCategory(input.personId, input.categoryId);
        if (!category) throw new TRPCError({ code: "NOT_FOUND", message: "That category no longer exists." });
      }
      const before = (await q.listExpenses(input.personId)).find((e) => e.id === input.id);
      const row = await q.updateExpense(input.personId, input.id, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.amountRupees !== undefined ? { amountPaise: toPaise(input.amountRupees) } : {}),
        ...(input.categoryId !== undefined ? { categoryId: input.categoryId } : {}),
        ...(input.isAdvance !== undefined ? { isAdvance: input.isAdvance } : {}),
        ...(input.imageKey !== undefined ? { imageKey: input.imageKey } : {}),
        ...(input.imageToken !== undefined ? { imageToken: input.imageToken } : {}),
      });
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That expense no longer exists." });
      if (before && input.imageKey !== undefined && before.imageKey && before.imageKey !== input.imageKey) {
        await removeStoredImage(before.imageKey, before.imageToken);
      }
      return row;
    }),

  deleteExpense: publicProcedure
    .input(z.object({ personId: personIdSchema, id: z.uuid() }))
    .mutation(async ({ input }) => {
      const row = await q.deleteExpense(input.personId, input.id);
      if (!row) throw new TRPCError({ code: "NOT_FOUND", message: "That expense no longer exists." });
      await removeStoredImage(row.imageKey, row.imageToken);
      return row;
    }),
});

export const appRouter = router({
  auth: authRouter,
  files: filesRouter,
  ghar: gharRouter,
});

export type AppRouter = typeof appRouter;