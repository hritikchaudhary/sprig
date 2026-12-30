// A test run owns its databases and image directories. No application database
// URL, credentials or provider configuration is passed to a browser server.
import { randomBytes, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";

import { checkStartup } from "./check-startup.mjs";
import { testDatabase } from "./test-database.mjs";

const url = testDatabase(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
// Check the actual client output before starting a server. CI builds in
// this shell with fresh runtime-only values. Never print a matching value.
const serverOnly = [
  "APP_ENCRYPTION_KEY",
  "PLANTS_SHARED_SECRET",
  "BETTER_AUTH_SECRET",
  "DATABASE_URL",
  "TEST_DATABASE_URL",
  "VAPID_PRIVATE_KEY",
  "S3_SECRET_ACCESS_KEY",
  "GITHUB_CLIENT_SECRET",
  "GOOGLE_CLIENT_SECRET",
  "OLLAMA_API_KEY",
]
  .map((key) => process.env[key])
  .filter((value) => value && value.length >= 16);
for (const file of readdirSync(".next/static", { recursive: true, withFileTypes: true })) {
  if (!file.isFile()) continue;
  const bytes = readFileSync(join(file.parentPath, file.name));
  // A client component importing a runtime value from db/schema also ships
  // Drizzle and the schema. Keep shared enums in browser-safe modules.
  if (file.name.endsWith(".js") && bytes.includes("drizzle:entityKind")) {
    throw new Error("Drizzle is in a browser bundle. Check client imports from db/schema.");
  }
  if (serverOnly.some((value) => bytes.includes(value))) {
    throw new Error("Server configuration was found in a browser bundle. Discard this build.");
  }
}

// Prepare standalone assets once so simultaneous boot probes never race a copy.
for (const path of ["public", ".next/static", "db/migrations"]) {
  cpSync(path, `.next/standalone/${path}`, { recursive: true });
}
const client = new pg.Client(url.toString());
await client.connect();
try {
  const args = process.argv.slice(2);
  const selected = args.some((arg) => arg === "--project" || arg.startsWith("--project="));
  // Each engine starts with a clean garden, its own auth rate limits and
  // a fresh server process. Passing --project exercises only that engine.
  const projects = selected ? [""] : ["chromium", "webkit"];
  for (const project of projects)
    for (const mode of ["startup", "single", "multi"]) {
      if (mode === "startup" && project !== projects[0]) continue;
      if (
        mode !== "startup" &&
        ["single", "multi"].includes(process.env.SPRIG_BROWSER_MODE) &&
        process.env.SPRIG_BROWSER_MODE !== mode
      )
        continue;
      const name = "sprig_browser_" + randomUUID().replaceAll("-", "");
      await client.query("CREATE DATABASE " + name);
      const data = mkdtempSync(join(tmpdir(), "sprig-browser-"));
      try {
        const env = {
          ...process.env,
          AUTH_MODE: mode === "startup" ? "single" : mode,
          DATA_DIR: data,
          DATABASE_URL: new URL("/" + name, url).href,
          STORAGE_DRIVER: "local",
          APP_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
          PLANTS_SHARED_SECRET: randomBytes(32).toString("hex"),
          BETTER_AUTH_SECRET: mode === "multi" ? randomBytes(32).toString("hex") : "",
          NEXT_TELEMETRY_DISABLED: "1",
          TZ: "UTC",
          PLANTS_MODE: "selfhost",
        };
        for (const key of Object.keys(env))
          if (/^(S3_|NTFY_|GOOGLE_|GITHUB_CLIENT|OLLAMA_|VAPID_)/.test(key)) delete env[key];
        // The browser intercepts the OAuth action. No external auth is used.
        if (mode === "multi") {
          env.GITHUB_CLIENT_ID = "fixture";
          env.GITHUB_CLIENT_SECRET = randomBytes(32).toString("hex");
        }
        if (mode === "startup") {
          await checkStartup(env);
          continue;
        }
        const child = spawn(
          process.execPath,
          [
            "node_modules/@playwright/test/cli.js",
            "test",
            mode + ".spec.ts",
            ...(project ? ["--project", project] : []),
            ...args,
          ],
          { env, stdio: "inherit" },
        );
        const code = await new Promise((resolve) => child.once("exit", resolve));
        if (code !== 0) process.exitCode = 1;
      } finally {
        await client.query("DROP DATABASE " + name + " WITH (FORCE)");
        rmSync(data, { recursive: true, force: true });
      }
    }
} finally {
  await client.end();
}
