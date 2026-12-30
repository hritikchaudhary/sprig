import { afterAll } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
// Deterministic, valid 32-byte base64 encryption key for crypto tests.
process.env.APP_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");

// Never inherit a developer's garden, storage or external services in a worker.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || "postgres://127.0.0.1:1/sprig_test";
process.env.STORAGE_DRIVER = "local";
for (const key of Object.keys(process.env)) {
  if (/^(S3_|NTFY_|GOOGLE_|GITHUB_CLIENT|OLLAMA_|VAPID_|BETTER_AUTH_)/.test(key)) delete process.env[key];
}
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "sprig-test-"));
const data = process.env.DATA_DIR;
afterAll(() => rmSync(data, { recursive: true, force: true }));
globalThis.fetch = async () => new Response(null, { status: 503 });
