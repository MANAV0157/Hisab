import { describe, expect, it, vi } from "vitest";
import { TRPCError } from "@trpc/server";
import { makeCaller } from "./_core/test-caller";

// Full rationale for what gets mocked below (and why ./_core/trpc doesn't
// need to be) lives on server/_core/test-caller.ts, next to makeCaller —
// mock every _core module routers.ts touches.
vi.mock("./_core/auth", () => {
  class AuthError extends Error {}
  return {
    authProvider: () => ({ login: vi.fn(), logout: vi.fn(), getSession: vi.fn() }),
    registerLocalUser: vi.fn(),
    AuthError,
    EmailTakenError: class EmailTakenError extends AuthError {},
  };
});

vi.mock("./_core/storage", () => ({
  storageCommit: vi.fn(),
  storageDeleteAnonymous: vi.fn(),
  storagePutUrl: vi.fn(),
  storageWrite: vi.fn(),
  storageUploadToken: (key: string) => `token-for:${key}`,
  verifyStorageUploadToken: (key: string, token: string) => token === `token-for:${key}`,
  StorageError: class StorageError extends Error {
    code: string;
    constructor(message: string, code: string) {
      super(message);
      this.code = code;
    }
  },
}));

vi.mock("./db", () => ({
  listPersons: vi.fn(),
  getPerson: vi.fn(),
  createPerson: vi.fn(),
  updatePerson: vi.fn(),
  deletePerson: vi.fn(),
  listCategories: vi.fn(),
  getCategory: vi.fn(),
  createCategory: vi.fn(),
  renameCategory: vi.fn(),
  deleteCategory: vi.fn(),
  listExpenses: vi.fn(),
  createExpense: vi.fn(),
  updateExpense: vi.fn(),
  deleteExpense: vi.fn(),
  getPersonSummary: vi.fn(),
  getOverview: vi.fn(),
}));

const { sanitizeBasename, appRouter } = await import("./routers");
const { storageCommit, storageDeleteAnonymous, storagePutUrl, StorageError } = await import("./_core/storage");
const q = await import("./db");
const { registerLocalUser, EmailTakenError } = await import("./_core/auth");

// C1c: uploadUrl's key is `${uuid}-${sanitizeBasename(name)}`. The uuid prefix
// only makes the key unguessable if the REST of the key isn't
// attacker-controlled — sanitizeBasename is what stops a caller-supplied
// `name` like "/../report.pdf" from steering path segments into someone
// else's key (which canonicalKey in storage.ts would then reject outright,
// but the point of sanitizing here is to never construct that key at all).
describe("sanitizeBasename", () => {
  it("passes a normal filename through unchanged", () => {
    expect(sanitizeBasename("report.pdf")).toBe("report.pdf");
  });

  it("takes only the last path segment, dropping any directory traversal", () => {
    expect(sanitizeBasename("/../report.pdf")).toBe("report.pdf");
    expect(sanitizeBasename("a/b/../evil.png")).toBe("evil.png");
    expect(sanitizeBasename("../../etc/passwd")).toBe("passwd");
  });

  it("strips characters outside [A-Za-z0-9._-]", () => {
    expect(sanitizeBasename("my file (final)!.png")).toBe("myfilefinal.png");
    expect(sanitizeBasename("héllo.png")).toBe("hllo.png");
  });

  it("collapses leading dots so a bare '.' or '..' basename can't survive", () => {
    expect(sanitizeBasename("..")).toBe("upload");
    expect(sanitizeBasename(".")).toBe("upload");
    // "upload.hidden", not "hidden": the leading dots are still gone (that is
    // the security property), but the last dot is now read as the extension
    // separator rather than deleted along with them.
    expect(sanitizeBasename("...hidden")).toBe("upload.hidden");
  });

  // Regression (observed 2026-08, published app gallery-app-gpkd51ak): a file
  // named 风景.png landed in storage as "<uuid>-png" — no dot, no extension.
  // Two rules compounded. The allowlist is ASCII-only, so a stem written
  // entirely in CJK is deleted, leaving ".png"; the leading-dot strip that
  // follows then ate the dot, because by that point the only dot left in the
  // string is the extension separator, not a dotfile prefix.
  //
  // The trigger is a stem with NO surviving ASCII, which is the common case for
  // Chinese/Japanese/Korean filenames — "微信图片_2026.png" was always fine,
  // because "_2026" survives and keeps a stem in front of the dot. That is why
  // this went unnoticed.
  it("keeps the extension when the stem is entirely non-ASCII", () => {
    expect(sanitizeBasename("风景.png")).toBe("upload.png");
    expect(sanitizeBasename("日本語.jpeg")).toBe("upload.jpeg");
    expect(sanitizeBasename("한글.png")).toBe("upload.png");
    expect(sanitizeBasename("相册/风景.png")).toBe("upload.png");
  });

  it("keeps the extension on names that already sanitized cleanly", () => {
    expect(sanitizeBasename("微信图片_2026.png")).toBe("_2026.png");
    expect(sanitizeBasename("IMG_1234.PNG")).toBe("IMG_1234.PNG");
    expect(sanitizeBasename("archive.tar.gz")).toBe("archive.tar.gz");
  });

  // A dotfile has no extension to preserve — the whole name is the stem.
  it("treats a leading-dot name as a stem, not as a bare extension", () => {
    expect(sanitizeBasename(".png")).toBe("png");
    expect(sanitizeBasename(".gitignore")).toBe("gitignore");
  });

  // The key is `${uuid}-${basename}`, so a "/" or "\\" surviving here would
  // steer path segments; an over-long extension would pad the key for no gain.
  it("never emits a path separator, and caps the extension", () => {
    expect(sanitizeBasename("C:\\photos\\风景.png")).toBe("upload.png");
    expect(sanitizeBasename("x." + "a".repeat(40))).toBe("x." + "a".repeat(10));
  });

  it("falls back to a constant when nothing survives sanitization", () => {
    expect(sanitizeBasename("???")).toBe("upload");
    expect(sanitizeBasename("")).toBe("upload");
    expect(sanitizeBasename("///")).toBe("upload");
  });
});

// C1d (regression): storageDeleteOwned runs the key through canonicalKey,
// which throws StorageError("forbidden") for a malformed key (e.g. a
// "../"-traversal segment) BEFORE any db/network access. files.remove had no
// try/catch, so that throw used to escape as a raw StorageError, which tRPC
// wraps as an opaque INTERNAL_SERVER_ERROR (500) for what is plainly bad
// client input. Exercise the real router (only auth/storage/db are mocked —
// ./_core/trpc is real) via makeCaller so this asserts the actual error the
// client would receive, not a re-implementation of the mapping.
describe("files.remove", () => {
  it("maps a malformed key (StorageError forbidden) to TRPCError BAD_REQUEST, not a raw throw", async () => {
    vi.mocked(storageDeleteAnonymous).mockRejectedValueOnce(
      new StorageError("unsafe storage key (diverges from platform normalization): ../evil.pdf", "forbidden"),
    );
    const caller = makeCaller({
      c: {} as never,
      db: {} as never,
      user: null,
    });

    const err = await caller.files.remove({ key: "../evil.pdf", uploadToken: "token-for:../evil.pdf" }).catch((e) => e);

    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("BAD_REQUEST");
  });
});

// 2026-12 audit: keys are public (every /app-storage/<key> link shows one), and
// commit/remove used to accept any key. Visitor B, having seen visitor A's file
// link, could delete A's upload. Both now require the token uploadUrl issued.
describe("files upload token", () => {
  const anonymous = { c: {} as never, db: {} as never, user: null };

  it("uploadUrl returns a token bound to the key it issued", async () => {
    vi.mocked(storagePutUrl).mockResolvedValueOnce({ uploadUrl: "https://u", publicPath: "/app-storage/k" });
    const r = await makeCaller(anonymous).files.uploadUrl({ name: "a.png", contentType: "image/png" });
    expect(r.uploadToken).toBe(`token-for:${r.key}`);
  });

  it("remove and commit refuse a key without its token, touching nothing", async () => {
    vi.mocked(storageDeleteAnonymous).mockClear();
    vi.mocked(storageCommit).mockClear();
    const caller = makeCaller(anonymous);
    const key = "6131188b-a-photo.png";

    for (const uploadToken of ["guess", `token-for:other-key`]) {
      await expect(caller.files.remove({ key, uploadToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(caller.files.commit({ key, name: "x", uploadToken })).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(storageDeleteAnonymous).not.toHaveBeenCalled();
    expect(storageCommit).not.toHaveBeenCalled();
  });

  // 2026-12 re-audit: every string an anonymous procedure stores gets a .max().
  it("bounds file names and content types", async () => {
    const caller = makeCaller(anonymous);
    await expect(caller.files.uploadUrl({ name: "a".repeat(256), contentType: "image/png" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(caller.files.uploadUrl({ name: "a.png", contentType: "x".repeat(256) })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(caller.files.commit({ key: "k", name: "a".repeat(256), uploadToken: "token-for:k" })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
  });

  it("remove and commit go through with the right token", async () => {
    vi.mocked(storageDeleteAnonymous).mockResolvedValueOnce(true);
    vi.mocked(storageCommit).mockResolvedValueOnce({ key: "k" } as never);
    const caller = makeCaller(anonymous);

    await expect(caller.files.commit({ key: "k", name: "a.png", uploadToken: "token-for:k" })).resolves.toEqual({ key: "k" });
    await expect(caller.files.remove({ key: "k", uploadToken: "token-for:k" })).resolves.toBe(true);
  });
});

// Regression (observed 2026-08-26, published app): signing up twice with the
// same email answered 500 INTERNAL_SERVER_ERROR whose message was the raw
// Drizzle failure — the INSERT statement plus every bound param, bcrypt hash
// included — which the signup form then printed at the user. The mapping now
// hangs off a type (EmailTakenError from _core/auth), not a regex over a
// driver-specific message.
describe("auth.signup", () => {
  const anonymous = { c: {} as never, db: {} as never, user: null };

  // 2026-12 re-audit: bcrypt reads only 72 bytes; anything far beyond is refused.
  it("refuses passwords over 1024 characters on signup and login", async () => {
    const caller = makeCaller(anonymous);
    const password = "x".repeat(1025);
    await expect(caller.auth.signup({ email: "a@example.test", password })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.auth.login({ email: "a@example.test", password })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(registerLocalUser).not.toHaveBeenCalledWith("a@example.test", password, undefined);
  });

  it("maps an already-registered email to TRPCError CONFLICT, not a 500", async () => {
    vi.mocked(registerLocalUser).mockRejectedValueOnce(
      new EmailTakenError("That email is already registered — try logging in instead."),
    );
    const caller = makeCaller(anonymous);

    const err = await caller.auth
      .signup({ email: "taken@example.test", password: "hunter2hunter2", name: "Test User" })
      .catch((e) => e);

    expect(err).toBeInstanceOf(TRPCError);
    expect((err as TRPCError).code).toBe("CONFLICT");
    expect((err as TRPCError).message).toMatch(/already registered/i);
    expect((err as TRPCError).message).not.toMatch(/insert into|Failed query|params:|\$2b\$/);
  });
});

// ── Hisab ────────────────────────────────────────────────────────────────────
// The app has no accounts, so every procedure is public — but every one takes a
// `personId` (a person's uuid), and that id is the ONLY thing keeping one
// person's data out of another's dashboard. These tests pin that boundary down.
describe("ghar: person separation and money handling", () => {
  const anonymous = { c: {} as never, db: {} as never, user: null };
  const P1 = "33333333-3333-4333-8333-333333333333";
  const P2 = "44444444-4444-4444-8444-444444444444";
  const CAT = "11111111-1111-4111-8111-111111111111";
  const EXP = "22222222-2222-4222-8222-222222222222";

  it("rejects any personId that is not a uuid", async () => {
    const caller = makeCaller(anonymous);
    for (const personId of ["person1", "person2", "", "admin", "not-a-uuid"]) {
      await expect(caller.ghar.summary({ personId: personId as never })).rejects.toMatchObject({
        code: "BAD_REQUEST",
      });
    }
  });

  it("passes the caller's personId straight through to every query", async () => {
    vi.mocked(q.getPersonSummary).mockResolvedValue({
      personId: P2,
      displayName: "Papa",
      projectName: "",
      totalExpenses: 0,
      totalCategories: 0,
      grandTotalPaise: 0,
      advanceTotalPaise: 0,
      advanceCount: 0,
      regularTotalPaise: 0,
      regularCount: 0,
      categories: [],
    });
    const caller = makeCaller(anonymous);

    await caller.ghar.summary({ personId: P2 });
    expect(q.getPersonSummary).toHaveBeenLastCalledWith(P2);

    vi.mocked(q.listExpenses).mockResolvedValue([]);
    await caller.ghar.expenses({ personId: P1 });
    expect(q.listExpenses).toHaveBeenLastCalledWith(P1);
  });

  it("adds, renames and removes people", async () => {
    vi.mocked(q.createPerson).mockResolvedValue({ id: P1, displayName: "Manav" } as never);
    vi.mocked(q.updatePerson).mockResolvedValue({ id: P1, displayName: "Manav Patel" } as never);
    vi.mocked(q.listExpenses).mockResolvedValue([]);
    vi.mocked(q.deletePerson).mockResolvedValue({ id: P1 } as never);
    const caller = makeCaller(anonymous);

    await caller.ghar.createPerson({ displayName: "  Manav  " });
    expect(q.createPerson).toHaveBeenLastCalledWith("Manav");

    await caller.ghar.updatePerson({ personId: P1, displayName: "Manav Patel" });
    expect(q.updatePerson).toHaveBeenLastCalledWith(P1, { displayName: "Manav Patel" });

    await caller.ghar.deletePerson({ personId: P1 });
    expect(q.deletePerson).toHaveBeenLastCalledWith(P1);

    await expect(caller.ghar.createPerson({ displayName: "   " })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.ghar.createPerson({ displayName: "x".repeat(81) })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("converts rupees to integer paise on create", async () => {
    vi.mocked(q.getCategory).mockResolvedValue({ id: CAT, personId: P1, name: "Colour" } as never);
    vi.mocked(q.createExpense).mockResolvedValue({ id: EXP } as never);
    const caller = makeCaller(anonymous);

    await caller.ghar.createExpense({ personId: P1, categoryId: CAT, name: "Red", amountRupees: 1000 });
    expect(q.createExpense).toHaveBeenLastCalledWith({
      personId: P1,
      categoryId: CAT,
      name: "Red",
      amountPaise: 100000,
      isAdvance: false,
      imageKey: null,
      imageToken: null,
    });

    // 12.345 rounds to the nearest paisa rather than truncating.
    await caller.ghar.createExpense({ personId: P1, categoryId: CAT, name: "Odd", amountRupees: 12.345 });
    expect(vi.mocked(q.createExpense).mock.calls.at(-1)?.[0].amountPaise).toBe(1235);
  });

  it("stores the receipt photo key and token when one is attached", async () => {
    vi.mocked(q.getCategory).mockResolvedValue({ id: CAT, personId: P1, name: "Cement" } as never);
    vi.mocked(q.createExpense).mockResolvedValue({ id: EXP } as never);
    const caller = makeCaller(anonymous);

    await caller.ghar.createExpense({
      personId: P1,
      categoryId: CAT,
      name: "Cement bags",
      amountRupees: 100,
      imageKey: "abc-receipt.jpg",
      imageToken: "tok",
    });
    expect(vi.mocked(q.createExpense).mock.calls.at(-1)?.[0]).toMatchObject({
      imageKey: "abc-receipt.jpg",
      imageToken: "tok",
    });
  });

  it("stores the ADVANCE flag, and defaults it to false when it is not sent", async () => {
    vi.mocked(q.getCategory).mockResolvedValue({ id: CAT, personId: P1, name: "Cement" } as never);
    vi.mocked(q.createExpense).mockResolvedValue({ id: EXP } as never);
    const caller = makeCaller(anonymous);

    await caller.ghar.createExpense({
      personId: P1,
      categoryId: CAT,
      name: "Advance to contractor",
      amountRupees: 50000,
      isAdvance: true,
    });
    expect(vi.mocked(q.createExpense).mock.calls.at(-1)?.[0]).toMatchObject({
      amountPaise: 5000000,
      isAdvance: true,
    });

    // An ordinary purchase must never be silently marked as an advance.
    await caller.ghar.createExpense({ personId: P1, categoryId: CAT, name: "Cement bags", amountRupees: 100 });
    expect(vi.mocked(q.createExpense).mock.calls.at(-1)?.[0].isAdvance).toBe(false);
  });

  it("lets an existing expense be switched between advance and regular", async () => {
    vi.mocked(q.listExpenses).mockResolvedValue([]);
    vi.mocked(q.updateExpense).mockResolvedValue({ id: EXP } as never);
    const caller = makeCaller(anonymous);

    await caller.ghar.updateExpense({ personId: P1, id: EXP, isAdvance: true });
    expect(vi.mocked(q.updateExpense).mock.calls.at(-1)?.[2]).toMatchObject({ isAdvance: true });

    await caller.ghar.updateExpense({ personId: P1, id: EXP, isAdvance: false });
    expect(vi.mocked(q.updateExpense).mock.calls.at(-1)?.[2]).toMatchObject({ isAdvance: false });

    // Omitting the flag must leave it untouched, not reset it.
    await caller.ghar.updateExpense({ personId: P1, id: EXP, name: "Renamed" });
    expect(vi.mocked(q.updateExpense).mock.calls.at(-1)?.[2]).not.toHaveProperty("isAdvance");
  });

  it("refuses a zero, negative or non-finite amount", async () => {
    vi.mocked(q.getCategory).mockResolvedValue({ id: CAT, personId: P1, name: "Colour" } as never);
    const caller = makeCaller(anonymous);

    for (const amountRupees of [0, -5, Number.POSITIVE_INFINITY, Number.NaN]) {
      await expect(
        caller.ghar.createExpense({ personId: P1, categoryId: CAT, name: "x", amountRupees }),
      ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    }
  });

  // The category must belong to the SAME person: otherwise a crafted request
  // could file an expense into another person's category.
  it("refuses to file an expense into another person's category", async () => {
    vi.mocked(q.getCategory).mockResolvedValue(null as never);
    const caller = makeCaller(anonymous);

    await expect(
      caller.ghar.createExpense({ personId: P2, categoryId: CAT, name: "x", amountRupees: 10 }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(q.getCategory).toHaveBeenLastCalledWith(P2, CAT);
    expect(q.createExpense).not.toHaveBeenCalled();
  });

  it("reports a missing row as NOT_FOUND rather than a 500", async () => {
    vi.mocked(q.listExpenses).mockResolvedValue([]);
    vi.mocked(q.deleteExpense).mockResolvedValue(null as never);
    vi.mocked(q.deleteCategory).mockResolvedValue(null as never);
    vi.mocked(q.renameCategory).mockResolvedValue(null as never);
    const caller = makeCaller(anonymous);

    await expect(caller.ghar.deleteExpense({ personId: P1, id: EXP })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(caller.ghar.deleteCategory({ personId: P1, id: CAT })).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
    await expect(
      caller.ghar.renameCategory({ personId: P1, id: CAT, name: "Tiles" }),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("bounds every string an anonymous visitor can store", async () => {
    const caller = makeCaller(anonymous);
    await expect(
      caller.ghar.createCategory({ personId: P1, name: "x".repeat(81) }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(caller.ghar.createCategory({ personId: P1, name: "   " })).rejects.toMatchObject({
      code: "BAD_REQUEST",
    });
    await expect(
      caller.ghar.updatePerson({ personId: P1, projectName: "x".repeat(201) }),
    ).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("exposes the full ghar surface and no leftover items router", () => {
    const procedures = Object.keys(appRouter._def.procedures);
    for (const p of [
      "ghar.overview",
      "ghar.summary",
      "ghar.expenses",
      "ghar.createPerson",
      "ghar.updatePerson",
      "ghar.deletePerson",
      "ghar.createCategory",
      "ghar.renameCategory",
      "ghar.deleteCategory",
      "ghar.createExpense",
      "ghar.updateExpense",
      "ghar.deleteExpense",
    ]) {
      expect(procedures).toContain(p);
    }
    expect(procedures).not.toContain("items.list");
  });
});