// The Hono app: tRPC API + receipt photo storage + (built) SPA.
// Shared by the Node server (index.ts) and the Vercel function (api/index.ts).
import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { trpcRequestGuards } from "./trpc-guards";
import { trpcHandler } from "./trpc-handler";
import { appRouter } from "../routers";
import { createContext } from "./context";
import { serveAppStorage, storageWrite, verifyStorageUploadToken } from "./storage";
import { mountClient } from "./serve";
import { TRPC_MAX_BATCH_SIZE } from "../../shared/constants";

export function createApp(): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => c.json({ ok: true }));

  // Receipt photo upload: the browser PUTs the bytes here (see storagePutUrl).
  app.put(
    "/api/upload/*",
    bodyLimit({ maxSize: 8 * 1024 * 1024, onError: (c) => c.json({ error: "file too large" }, 413) }),
    async (c) => {
      const key = decodeURIComponent(c.req.path.replace(/^\/api\/upload\//, ""));
      const token = c.req.query("token") ?? "";
      if (!verifyStorageUploadToken(key, token)) return c.json({ error: "forbidden" }, 403);
      try {
        const bytes = new Uint8Array(await c.req.arrayBuffer());
        await storageWrite(key, bytes);
        return c.json({ ok: true });
      } catch {
        return c.json({ error: "bad key" }, 400);
      }
    },
  );

  // tRPC — all app business endpoints live under /trpc.
  const TRPC_MAX_BODY_BYTES = 10 * 1024 * 1024;
  app.use("/trpc/*", trpcRequestGuards);
  app.use(
    "/trpc/*",
    bodyLimit({
      maxSize: TRPC_MAX_BODY_BYTES,
      onError: (c) => c.json({ error: { message: "request body too large" } }, 413),
    }),
  );
  app.use(
    "/trpc/*",
    trpcHandler({
      router: appRouter,
      createContext: (_opts, c) => createContext(c),
      maxBatchSize: TRPC_MAX_BATCH_SIZE,
    }),
  );

  // Stored receipt photos.
  app.all("/app-storage/*", (c) => serveAppStorage(c));

  // Client: built SPA when dist/public exists; dev is served by Vite (which proxies API).
  mountClient(app);

  return app;
}
