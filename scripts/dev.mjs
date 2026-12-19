// One-command dev starter for Hisab.
//
// Why this exists: `npm run dev` used to be a chains of shell binaries
// (`concurrently` -> `npm run` -> `tsx` -> `vite`). On Windows, PowerShell's
// execution policy and AppLocker can block the .ps1 / .cmd shims even when Node
// itself is fine, and the failure looks like "the website opens but the API is
// refused (ECONNREFUSED)". Here the API is started as a plain Node child
// process (the tsx API is a JS module) and Vite is started through its JS API,
// so the only binary npm has to run is `node`.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
process.chdir(root);

let stopping = false;
let api = null;

function startApi() {
  // tsx's API entry is a JS file, so `node` can run it directly.
  const tsxCli = path.join(root, "node_modules", "tsx", "dist", "cli.mjs");
  api = spawn(process.execPath, [tsxCli, "watch", "server/_core/index.ts"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
  });
  api.on("exit", (code) => {
    if (!stopping) {
      console.error(`[api] exited with code ${code ?? "?"} — stopping.`);
      shutdown(1);
    }
  });
}

async function startWeb() {
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: path.join(root, "vite.config.ts") });
  await server.listen();
  server.printUrls();
}

function shutdown(code = 0) {
  stopping = true;
  try { api?.kill(); } catch { /* already gone */ }
  setTimeout(() => process.exit(code), 200);
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

startApi();
try {
  await startWeb();
} catch (err) {
  console.error(err);
  shutdown(1);
}
