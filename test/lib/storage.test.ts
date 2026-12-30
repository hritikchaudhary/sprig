import { afterEach, expect, it, vi } from "vitest";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { S3Storage } from "@/lib/storage/s3";
import { LocalStorage } from "@/lib/storage/local";

afterEach(() => vi.unstubAllEnvs());

it("keeps local image operations inside the plant's folder", async () => {
  const storage = new LocalStorage();
  const data = Buffer.from([5, 1, 2, 3]);
  await storage.put("fern/card.webp", data, "image/webp");
  await storage.put("fern-two/card.webp", data, "image/webp");
  await expect(storage.put("../outside", data, "image/webp")).rejects.toThrow(/Unsafe/);
  expect(await storage.get("../outside")).toBeNull();
  await storage.deletePrefix("fern");
  expect(await storage.get("fern/card.webp")).toBeNull();
  expect(await storage.get("fern-two/card.webp")).toEqual(data);
});

it("rejects an unconfigured storage driver without exposing its input", async () => {
  vi.stubEnv("STORAGE_DRIVER", "fixture-mistake");
  await expect(import("@/lib/storage")).rejects.toThrow(/^Unknown STORAGE_DRIVER. Use local or s3\.$/);
});

it("rejects blank object storage credentials before contacting a service", () => {
  vi.stubEnv("S3_BUCKET", "fixture").stubEnv("S3_ACCESS_KEY_ID", " ");
  expect(() => new S3Storage()).toThrow(/S3_ACCESS_KEY_ID/);
});

it("round-trips object bytes on loopback and reports partial bulk deletion", async () => {
  // A real SDK request to an ephemeral loopback HTTP stub. No live buckets.
  const objects = new Map<string, Buffer>();
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    const key = url.pathname.slice("/fixture/".length);
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = Buffer.concat(chunks);
    if (req.method === "PUT") {
      objects.set(key, body);
      res.end();
      return;
    }
    if (req.method === "DELETE") {
      objects.delete(key);
      res.writeHead(204).end();
      return;
    }
    if (url.searchParams.has("list-type")) {
      const prefix = url.searchParams.get("prefix") ?? "";
      const items = [...objects.keys()]
        .filter((k) => k.startsWith(prefix))
        .map((k) => "<Contents><Key>" + k + "</Key></Contents>");
      res.end("<ListBucketResult><IsTruncated>false</IsTruncated>" + items.join("") + "</ListBucketResult>");
      return;
    }
    if (url.searchParams.has("delete")) {
      res.end(
        "<DeleteResult><Error><Key>fern/card.webp</Key><Code>AccessDenied</Code></Error></DeleteResult>",
      );
      return;
    }
    const file = objects.get(key);
    if (file) {
      res.end(file);
      return;
    }
    res.writeHead(404).end("<Error><Code>NoSuchKey</Code></Error>");
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw Error("Missing local address");
    const origin = "http://127.0.0.1:" + address.port;
    vi.stubEnv("S3_ENDPOINT", origin)
      .stubEnv("S3_BUCKET", "fixture")
      .stubEnv("S3_FORCE_PATH_STYLE", "true")
      .stubEnv("S3_REGION", "us-east-1")
      .stubEnv("S3_ACCESS_KEY_ID", randomUUID())
      .stubEnv("S3_SECRET_ACCESS_KEY", randomUUID());
    const storage = new S3Storage();
    const data = Buffer.from([1, 3, 5, 7, 9]);
    await storage.put("fern/card.webp", data, "image/webp");
    await storage.put("fern-two/card.webp", data, "image/webp");
    expect(await storage.get("fern/card.webp")).toEqual(data);
    expect(await storage.list("fern")).toEqual(["fern/card.webp"]);
    expect(new URL(await storage.publicUrl("fern/card.webp")).origin).toBe(origin);
    await storage.delete("fern-two/card.webp");
    expect(await storage.get("fern-two/card.webp")).toBeNull();
    await expect(storage.deletePrefix("fern")).rejects.toThrow(/cleanup/i);
    expect(await storage.get("fern/card.webp")).toEqual(data);
  } finally {
    server.close();
    server.closeAllConnections();
    await once(server, "close");
  }
});
