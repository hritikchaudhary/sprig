// The browser runner creates a separate database and image directory for
// these short-lived production processes. All providers use local fakes.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { createServer } from "node:net";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";

async function freePort() {
  const bind = createServer();
  bind.listen(0, "127.0.0.1");
  await once(bind, "listening");
  const port = bind.address().port;
  await new Promise((resolve) => bind.close(resolve));
  return port;
}

function probe(env, port) {
  const origin = "http://127.0.0.1:" + port;
  const child = spawn(process.execPath, ["scripts/browser-server.mjs"], {
    env: {
      ...env,
      HOSTNAME: "127.0.0.1",
      PORT: String(port),
      BETTER_AUTH_URL: "",
      SCHEDULER: "node-cron",
    },
    stdio: ["ignore", "pipe", "pipe"],
    timeout: 25000,
    killSignal: "SIGKILL",
  });
  let output = "";
  const capture = (bytes) => {
    if (output.length < 32768) output += bytes.toString();
  };
  child.stdout.on("data", capture);
  child.stderr.on("data", capture);
  const closed = once(child, "close");
  return {
    closed,
    output: () => output,
    async ready() {
      // Next may defer instrumentation until the first HTTP request.
      while (child.exitCode === null && child.signalCode === null) {
        const status = await fetch(origin + "/api/health", {
          signal: AbortSignal.timeout(3000),
          redirect: "error",
        })
          .then(async (response) => {
            await response.body?.cancel();
            return response.status;
          })
          .catch(() => 0);
        if (status === 200) return true;
        await delay(150);
      }
      return false;
    },
    async visit() {
      const response = await fetch(origin + "/calendar", {
        signal: AbortSignal.timeout(8000),
        redirect: "error",
      });
      assert.equal(response.status, 200);
      await response.text();
    },
    async stop() {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
      await closed;
    },
  };
}

export async function checkStartup(env) {
  const invalid = probe({ ...env, AUTH_MODE: "multi", BETTER_AUTH_SECRET: "" }, await freePort());
  try {
    assert.equal(await invalid.ready(), false, "A blank multi-user secret must stop startup.");
    const [code] = await invalid.closed;
    assert.equal(code, 1);
    const output = invalid.output();
    if (
      !output.includes("BETTER_AUTH_SECRET") ||
      output.includes("migrations applied") ||
      output.includes(env.APP_ENCRYPTION_KEY)
    ) {
      throw new Error("Unsafe failure during configuration validation.");
    }
    console.log("Rejected an invalid multi-user configuration before migration.");
  } finally {
    await invalid.stop();
  }

  const ports = await Promise.all([freePort(), freePort()]);
  assert.notEqual(ports[0], ports[1]);
  const shared = { ...env, OLLAMA_API_KEY: randomBytes(32).toString("hex") };
  const db = new pg.Client(env.DATABASE_URL);
  const servers = ports.map((port) => probe(shared, port));
  try {
    const ready = await Promise.all(servers.map((server) => server.ready()));
    assert.deepEqual(ready, [true, true], "Both processes must finish a fresh database startup.");
    await Promise.all(servers.map((server) => server.visit()));
    await db.connect();
    const {
      rows: [state],
    } = await db.query(`SELECT
      (SELECT count(*)::int FROM drizzle.__drizzle_migrations) AS migrations,
      (SELECT count(*)::int FROM "user") AS users,
      (SELECT count(*)::int FROM settings) AS settings,
      (SELECT count(*)::int FROM provider_credentials WHERE user_id IS NULL) AS providers,
      (SELECT count(*)::int FROM provider_routing) AS routes,
      (SELECT count(DISTINCT call_site)::int FROM provider_routing) AS sites`);
    const journal = JSON.parse(readFileSync("db/migrations/meta/_journal.json", "utf8"));
    assert.equal(state.migrations, journal.entries.length);
    assert.equal(state.users, 1);
    assert.equal(state.settings, 1);
    assert.equal(state.providers, 1);
    assert.ok(state.sites > 0);
    assert.equal(state.routes, state.sites);
    console.log("Two cold starts produced one migration history, owner, settings row and shared provider.");
  } finally {
    await Promise.all(servers.map((server) => server.stop()));
    await db.end();
  }
}
