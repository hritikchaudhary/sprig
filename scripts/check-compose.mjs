// Run only against a local daemon. No operator .env file, default container,
// image tag, garden database or pre-existing external volume is used.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { parseEnv } from "node:util";
import { resolve } from "node:path";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:net";
import assert from "node:assert/strict";
import { chromium, expect } from "@playwright/test";
import sharp from "sharp";
import JSZip from "jszip";

const project = "sprigcheck" + randomBytes(8).toString("hex");
const volumes = [project + "_db", project + "_images"];
const restored = volumes.map((name) => name + "_restore");
const image = project + ":test";
const scratch = mkdtempSync(join(tmpdir(), project));
const file = join(scratch, ".env");
const env = Object.fromEntries(
  ["PATH", "HOME", "DOCKER_CONFIG", "DOCKER_HOST", "TMPDIR", "XDG_CONFIG_HOME"]
    .filter((key) => process.env[key])
    .map((key) => [key, process.env[key]]),
);
env.SPRIG_ENV_FILE = file;
const compose = ["compose", "--project-name", project, "--file", "docker-compose.yml", "--env-file", file];
function docker(args, options = {}) {
  const run = spawnSync("docker", args, {
    env,
    encoding: options.binary ? null : "utf8",
    input: options.input,
    timeout: options.timeout ?? 90000,
    maxBuffer: 32 * 1024 * 1024,
  });
  if (run.status !== 0) {
    // The Compose environment and logs may contain secrets. Restrict output
    // to error codes and build stages, never print raw child output.
    const codes = [
      ...new Set(
        String(run.stderr ?? "").match(
          /(?:TS\d{4}|EAI_AGAIN|ETIMEDOUT|ECONNRESET|ENOTFOUND|EINTEGRITY|ENOSPC|EACCES|ECONNREFUSED|EUSAGE|ERESOLVE)/g,
        ),
      ),
    ];
    throw new Error(
      `Docker ${args[0]} ${options.step ?? ""} failed (${run.error?.code ?? run.status}) ${codes.join(", ")}`,
    );
  }
  return options.binary ? run.stdout : run.stdout.trim();
}
function service(step, args = [], timeout) {
  return docker([...compose, step, ...args], { step, timeout });
}
async function port() {
  const server = createServer();
  await new Promise((resolve, reject) => server.once("error", reject).listen(0, "127.0.0.1", resolve));
  const value = server.address().port;
  await new Promise((resolve) => server.close(resolve));
  return value;
}
const created = [];
let started = false,
  built = false,
  browser;
try {
  const socket =
    env.DOCKER_HOST || docker(["context", "inspect", "--format", '{{(index .Endpoints "docker").Host}}']);
  if (!socket.startsWith("unix:///")) throw Error("Select a local Docker Unix socket.");
  const address = await port();
  const baseURL = "http://127.0.0.1:" + address;
  copyFileSync(".env.example", join(scratch, ".env.example"));
  const configure = () =>
    spawnSync("sh", [resolve("scripts/setup-env.sh")], { env, cwd: scratch, timeout: 10000 });
  assert.equal(configure().status, 0);
  const original = readFileSync(file, "utf8");
  assert.equal(statSync(file).mode & 0o777, 0o600);
  assert.equal(configure().status, 1);
  if (readFileSync(file, "utf8") !== original) throw Error("Setup changed an existing installation.");
  const defaults = parseEnv(original);
  const { APP_ENCRYPTION_KEY, PLANTS_SHARED_SECRET, POSTGRES_PASSWORD } = defaults;
  assert.equal(Buffer.from(APP_ENCRYPTION_KEY, "base64").length, 32);
  assert.equal(PLANTS_SHARED_SECRET.length, 64);
  assert.equal(POSTGRES_PASSWORD.length, 48);
  if (defaults.DATABASE_URL !== "postgres://plants:" + POSTGRES_PASSWORD + "@db:5432/plants")
    throw Error("Invalid setup database");
  const sourceURL = "https://example.invalid/synthetic-fork";
  const values = {
    NEXT_PUBLIC_APP_ORIGIN: baseURL,
    NEXT_PUBLIC_SOURCE_URL: sourceURL,
    SPRIG_PORT: String(address),
    POSTGRES_PASSWORD,
    POSTGRES_DB: project,
    DATABASE_URL: "postgres://plants:" + POSTGRES_PASSWORD + "@db:5432/" + project,
  };
  const sample = original.replace(/^([A-Z0-9_]+)=.*$/gm, (line, key) =>
    Object.hasOwn(values, key) ? key + "=" + values[key] : line,
  );
  function selectVolumes(names) {
    writeFileSync(
      file,
      sample +
        "\n" +
        [
          "SPRIG_DB_VOLUME=" + names[0],
          "SPRIG_DATA_VOLUME=" + names[1],
          "SPRIG_DB_CONTAINER=" + project + "-db",
          "SPRIG_CONTAINER=" + project + "-app",
          "SPRIG_IMAGE=" + image,
        ].join("\n") +
        "\n",
      { mode: 0o600 },
    );
    const config = JSON.parse(service("config", ["--format", "json"]));
    const app = config.services.plants,
      db = config.services.db;
    assert.equal(config.name, project);
    assert.equal(db.container_name, project + "-db");
    assert.equal(app.container_name, project + "-app");
    assert.equal(app.image, image);
    assert.equal(app.ports.length, 1);
    assert.equal(app.ports[0].host_ip, "127.0.0.1");
    assert.equal(Number(app.ports[0].published), address);
    assert.equal(app.environment.DATA_DIR, "/data");
    assert.equal(app.environment.STORAGE_DRIVER, "local");
    assert.equal(app.environment.AUTH_MODE, "single");
    assert.equal(app.environment.BETTER_AUTH_SECRET, "");
    assert.equal(app.environment.NEXT_PUBLIC_APP_ORIGIN, baseURL);
    assert.equal(app.build.args.NEXT_PUBLIC_APP_ORIGIN, baseURL);
    assert.equal(app.build.args.NEXT_PUBLIC_SOURCE_URL, sourceURL);
    assert.equal(db.environment.POSTGRES_DB, project);
    assert.equal(db.environment.POSTGRES_USER, "plants");
    if (
      app.environment.DATABASE_URL !== values.DATABASE_URL ||
      db.environment.POSTGRES_PASSWORD !== values.POSTGRES_PASSWORD
    )
      throw Error("The generated database configuration was overridden");
    for (const name of [
      "GITHUB_CLIENT_ID",
      "GOOGLE_CLIENT_ID",
      "NTFY_URL",
      "OLLAMA_API_KEY",
      "VAPID_PRIVATE_KEY",
      "S3_ACCESS_KEY_ID",
    ])
      if (app.environment[name]) throw Error("Unexpected service configuration");
    for (const [i, svc] of [db, app].entries()) {
      const [mount] = svc.volumes;
      assert.equal(svc.volumes.length, 1);
      assert.equal(mount.type, "volume");
      assert.equal(mount.target, i ? "/data" : "/var/lib/postgresql/data");
      assert.equal(config.volumes[mount.source].name, names[i]);
      assert.equal(config.volumes[mount.source].external, true);
    }
  }
  selectVolumes(volumes);
  const existing = docker(["volume", "ls", "--format", "{{.Name}}"]).split("\n");
  if (
    [...volumes, ...restored].some((name) => existing.includes(name)) ||
    docker(["image", "ls", "-q", image])
  )
    throw Error("Refusing to reuse resources");
  console.log("Checked disposable Compose names, database, volumes and loopback port");
  for (const name of [...volumes, ...restored]) {
    docker(["volume", "create", "--label", "sprig.check=" + project, name]);
    created.push(name);
  }
  service("build", ["plants"], 720000);
  built = true;
  console.log("Docker build passed");
  started = true;
  service("up", ["--no-build", "-d", "--wait", "--wait-timeout", "130"], 185000);
  async function health() {
    for (const endpoint of ["/api/health", "/api/auth/get-session"]) {
      await expect
        .poll(
          async () => {
            try {
              return (
                await fetch(baseURL + endpoint, { redirect: "error", signal: AbortSignal.timeout(2500) })
              ).status;
            } catch {
              return 0;
            }
          },
          { timeout: 60000 },
        )
        .toBe(200);
    }
  }
  await health();
  console.log("Compose health and blank-secret session passed");
  browser = await chromium.launch();
  const page = await browser.newPage({ baseURL, serviceWorkers: "block" });
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === baseURL ? route.continue() : route.abort(),
  );
  const button = (name) => page.getByRole("button", { name, exact: typeof name === "string" });
  await page.goto("/onboarding");
  await button("Skip location").click();
  await button("Continue").click();
  await button("Continue").click();
  await button("Continue without AI").click();
  await button(/do this later/i).click();
  await page.getByRole("link", { name: "Add your first plant" }).click();
  const add = page.getByRole("dialog", { name: "Add a plant" });
  const field = add.getByRole("textbox", { name: "Plant name", exact: true });
  await expect(field).toBeFocused();
  await field.fill("Compose fern");
  await expect(add.getByRole("button", { name: "Pick from library", exact: true })).toBeVisible();
  const [choosing] = await Promise.all([
    page.waitForEvent("filechooser"),
    add.getByRole("button", { name: "Pick from library", exact: true }).click(),
  ]);
  const photo = await sharp({ create: { width: 160, height: 120, channels: 3, background: "#4a815f" } })
    .png()
    .toBuffer();
  await choosing.setFiles({ name: "fern.png", mimeType: "image/png", buffer: photo });
  await expect(add.getByRole("img", { name: "Your photo" })).toBeVisible();
  await expect(field).toHaveValue("Compose fern");
  await expect(add.getByRole("checkbox", { name: "Add a watering reminder" })).toBeChecked();
  await add.getByRole("button", { name: "Add plant", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Compose fern", exact: true })).toBeVisible();
  await page.goto("/settings");
  await expect(page.getByRole("link", { name: "Source code" })).toHaveAttribute("href", sourceURL);
  console.log("Configured fork link matches the public build setting");
  const snapshot = async () => {
    const response = await page.request.get("/api/export", {
      headers: { origin: baseURL, "sec-fetch-site": "same-origin" },
    });
    assert.equal(response.status(), 200);
    const archive = await JSZip.loadAsync(await response.body());
    const rows = JSON.parse(await archive.file("plants.json").async("string"));
    assert.equal(rows.plants.length, 1);
    assert.equal(rows.plants[0].nickname, "Compose fern");
    assert.equal(rows.schedules.length, 1);
    assert.equal(rows.schedules[0].plantId, rows.plants[0].id);
    assert.equal(rows.schedules[0].taskType, "water");
    assert.equal(rows.schedules[0].intervalDays, 7);
    assert.equal(rows.photos.length, 1);
    assert.equal(rows.plants[0].heroPhotoId, rows.photos[0].id);
    const path = "/api/images/" + rows.plants[0].id + "/" + rows.photos[0].id + "-full.webp";
    const fresh = await page.request.get(path);
    assert.equal(fresh.status(), 200);
    const bytes = await fresh.body();
    assert.ok(bytes.equals(await archive.file(path.slice(5)).async("nodebuffer")));
    return bytes;
  };
  const before = await snapshot();
  service("restart", ["plants"]);
  await health();
  assert.ok(before.equals(await snapshot()));
  console.log("Manual setup, upload, ZIP image and restart durability passed");
  // Stop garden writes while pairing the SQL snapshot and local files.
  // Recovery gets a completely new Postgres data directory and image volume.
  service("stop", ["plants"]);
  const transfer = (args, input) => docker([...compose, ...args], { binary: true, input, step: args[0] });
  const dump = transfer([
    "exec",
    "-T",
    "db",
    "pg_dump",
    "-U",
    "plants",
    "-Fc",
    "--no-owner",
    "--no-privileges",
    project,
  ]);
  const tar = ["run", "--rm", "--no-deps", "-T", "--entrypoint", "tar", "plants", "-C", "/data"];
  const images = transfer([...tar, "-cf", "-", "images"]);
  assert.equal(dump.subarray(0, 5).toString(), "PGDMP");
  assert.ok(images.length > 1024);
  service("down", ["--timeout", "10"]);
  started = false;
  selectVolumes(restored);
  started = true;
  service("up", ["-d", "--wait", "db"]);
  transfer(
    [
      "exec",
      "-T",
      "db",
      "pg_restore",
      "-U",
      "plants",
      "--no-owner",
      "--no-privileges",
      "--single-transaction",
      "-d",
      project,
    ],
    dump,
  );
  transfer([...tar, "-xf", "-"], images);
  service("up", ["--no-build", "-d", "--wait", "--wait-timeout", "130"], 185000);
  await health();
  assert.ok(before.equals(await snapshot()));
  console.log("Postgres and local files restored into new volumes with identical photo bytes");
} finally {
  await browser?.close().catch(() => {});
  try {
    if (started) service("down", ["--timeout", "10"]);
    for (const name of created) {
      const owner = docker(["volume", "inspect", "--format", '{{index .Labels "sprig.check"}}', name]);
      if (owner === project) docker(["volume", "rm", name]);
    }
    if (built) docker(["image", "rm", image]);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}
