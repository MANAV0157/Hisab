import "dotenv/config";
import { serve } from "@hono/node-server";
import { createApp } from "./app";
import { env } from "./env";
import { closeDb, initDb } from "./db";
import { createShutdown } from "./shutdown";

const app = createApp();
const port = env.isProd ? env.port : env.apiPort;

await initDb();
const server = serve({ fetch: app.fetch, port });
// eslint-disable-next-line no-console
console.log(`[server] listening on :${port} (${env.isProd ? "prod" : "dev-api"})`);

const shutdown = createShutdown({ server, closeDb });
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
