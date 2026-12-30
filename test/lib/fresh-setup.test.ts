import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readlinkSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseEnv } from "node:util";
import { afterEach, describe, expect, it } from "vitest";

const repo = resolve(import.meta.dirname, "../..");
const scratchRoots = new Set<string>();

function makeScratch() {
  const root = mkdtempSync(join(tmpdir(), "sprig-fresh-setup-"));
  scratchRoots.add(root);
  mkdirSync(join(root, "scripts"));
  for (const file of ["scripts/setup.sh", "scripts/setup-env.sh", ".env.example", "docker-compose.yml"]) {
    copyFileSync(join(repo, file), join(root, file));
  }

  const bin = join(root, "bin");
  mkdirSync(bin);
  const dockerLog = join(root, "docker-calls.log");
  const fakeDocker = join(bin, "docker");
  writeFileSync(
    fakeDocker,
    `#!/bin/sh
printf '%s\\n' "$*" >> "$FAKE_DOCKER_LOG"
if [ "$1" = 'context' ] && [ "$2" = 'inspect' ]; then
  printf '%s\\n' 'unix:///var/run/docker.sock'
  exit 0
fi
case "$1" in
  compose)
    if [ "$2" = 'version' ]; then exit 0; fi
    if [ "$2" = 'up' ] && [ "$3" = '--help' ]; then printf '%s\\n' '  --wait [flags]'; exit 0; fi
    case " $* " in *' up -d --build --wait '*) exit "\${FAKE_DOCKER_UP_STATUS:-0}" ;; esac
    ;;
  buildx) exit "\${FAKE_BUILDX_STATUS:-0}" ;;
  info) exit "\${FAKE_DOCKER_INFO_STATUS:-0}" ;;
  volume)
    case "$2" in
      ls) exit 0 ;;
      create) exit 0 ;;
    esac
    ;;
esac
exit 127
`,
  );
  chmodSync(fakeDocker, 0o700);
  return { root, bin, dockerLog };
}

function runSetup(
  scratch: ReturnType<typeof makeScratch>,
  additions: Record<string, string> = {},
) {
  const home = join(scratch.root, "home");
  mkdirSync(home, { recursive: true });
  return spawnSync("/bin/sh", ["scripts/setup.sh"], {
    cwd: scratch.root,
    encoding: "utf8",
    timeout: 20_000,
    env: {
      PATH: `${scratch.bin}:/usr/bin:/bin`,
      HOME: home,
      NODE_ENV: "test",
      LC_ALL: "C",
      FAKE_DOCKER_LOG: scratch.dockerLog,
      ...additions,
    },
  });
}

function dockerCalls(scratch: ReturnType<typeof makeScratch>): string[] {
  return existsSync(scratch.dockerLog)
    ? readFileSync(scratch.dockerLog, "utf8").trim().split("\n").filter(Boolean)
    : [];
}

function readEnv(root: string) {
  return new Map(Object.entries(parseEnv(readFileSync(join(root, ".env"), "utf8"))));
}

afterEach(() => {
  for (const root of scratchRoots) rmSync(root, { recursive: true, force: true });
  scratchRoots.clear();
});

describe("fresh self-host setup CLI", () => {
  it("creates a private, uniquely named local garden and waits for it", () => {
    const scratch = makeScratch();
    const result = runSetup(scratch);

    expect(result.status).toBe(0);
    expect(result.stdout).toContain("http://localhost:3010");
    expect(existsSync(join(scratch.root, ".env"))).toBe(true);
    expect(lstatSync(join(scratch.root, ".env")).mode & 0o777).toBe(0o600);

    const env = readEnv(scratch.root);
    const password = env.get("POSTGRES_PASSWORD");
    expect(password).toBeTruthy();
    expect(env.get("DATABASE_URL") === `postgres://plants:${password}@db:5432/plants`).toBe(true);

    const project = env.get("COMPOSE_PROJECT_NAME") ?? "";
    expect(project).toMatch(/^sprig-[a-f0-9]{16}$/);
    for (const key of ["SPRIG_DB_VOLUME", "SPRIG_DATA_VOLUME", "SPRIG_CONTAINER", "SPRIG_DB_CONTAINER", "SPRIG_IMAGE"]) {
      const value = env.get(key) ?? "";
      expect(value.length).toBeGreaterThan(0);
      expect(value).toContain(project);
      expect(value).not.toBe("plants_db");
      expect(value).not.toBe("plants_data");
      expect(value).not.toBe("plants");
      expect(value).not.toBe("plants:latest");
    }
    const calls = dockerCalls(scratch);
    expect(calls.some((call) => call.startsWith("context inspect"))).toBe(true);
    expect(calls.some((call) => call === "info" || call.startsWith("info "))).toBe(true);
    expect(calls.some((call) => call === "compose version")).toBe(true);
    expect(calls.some((call) => call.includes("compose up --help"))).toBe(true);
    expect(calls.some((call) => call.includes("volume ls -q"))).toBe(true);
    expect(calls.some((call) => call.includes("compose") && call.includes("up -d --build --wait"))).toBe(true);
    expect(calls.filter((call) => call.startsWith("volume create "))).toEqual([
      "volume create " + env.get("SPRIG_DB_VOLUME"),
      "volume create " + env.get("SPRIG_DATA_VOLUME"),
    ]);
    for (const value of [env.get("APP_ENCRYPTION_KEY"), env.get("PLANTS_SHARED_SECRET"), password]) {
      expect(!!value && !(result.stdout + result.stderr).includes(value)).toBe(true);
    }
  });

  it.each([
    ["existing .env", (root: string) => writeFileSync(join(root, ".env"), "SAFE_SENTINEL=keep-me\n")],
    ["dangling .env symlink", (root: string) => symlinkSync("missing-target", join(root, ".env"))],
  ])("refuses the %s without touching it or calling Docker", (_label, createEnv) => {
    const scratch = makeScratch();
    createEnv(scratch.root);
    const before = lstatSync(join(scratch.root, ".env"));
    const linkTarget = before.isSymbolicLink() ? readlinkSync(join(scratch.root, ".env")) : undefined;
    const content = before.isFile() ? readFileSync(join(scratch.root, ".env"), "utf8") : undefined;

    const result = runSetup(scratch);

    expect(result.status).not.toBe(0);
    expect(dockerCalls(scratch)).toEqual([]);
    if (linkTarget) expect(readlinkSync(join(scratch.root, ".env"))).toBe(linkTarget);
    if (content !== undefined) expect(readFileSync(join(scratch.root, ".env"), "utf8")).toBe(content);
  });

  it.each([
    ["DATABASE_URL", { DATABASE_URL: "postgres://inherited.invalid/db" }],
    ["COMPOSE_FILE", { COMPOSE_FILE: "different-compose.yml" }],
    ["SPRIG_DB_VOLUME", { SPRIG_DB_VOLUME: "inherited_volume" }],
    ["remote Docker host", { DOCKER_HOST: "tcp://example.invalid:2376" }],
  ])("refuses inherited %s before creating .env", (_label, additions) => {
    const scratch = makeScratch();
    const result = runSetup(scratch, additions);

    expect(result.status).not.toBe(0);
    expect(existsSync(join(scratch.root, ".env"))).toBe(false);
    expect(dockerCalls(scratch)).toEqual([]);
  });

  it("refuses a Compose override file before Docker can load it", () => {
    const scratch = makeScratch();
    writeFileSync(join(scratch.root, "docker-compose.override.yml"), "services: {}");
    expect(runSetup(scratch).status).not.toBe(0);
    expect(existsSync(join(scratch.root, ".env"))).toBe(false);
    expect(dockerCalls(scratch)).toEqual([]);
  });

  it("stops when Docker preflight fails without creating .env", () => {
    const scratch = makeScratch();
    const result = runSetup(scratch, { FAKE_DOCKER_INFO_STATUS: "1" });

    expect(result.status).not.toBe(0);
    expect(existsSync(join(scratch.root, ".env"))).toBe(false);
    expect(dockerCalls(scratch).some((call) => call === "info" || call.startsWith("info "))).toBe(true);
    expect(dockerCalls(scratch).some((call) => call.includes("compose") && call.includes("up"))).toBe(false);
  });

  it("does not create an installation when Buildx is missing", () => {
    const scratch = makeScratch();
    const result = runSetup(scratch, { FAKE_BUILDX_STATUS: "1" });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Buildx");
    expect(existsSync(join(scratch.root, ".env"))).toBe(false);
    expect(dockerCalls(scratch).some((call) => call.startsWith("volume create"))).toBe(false);
  });

  it("keeps generated .env and gives retry guidance when compose up fails", () => {
    const scratch = makeScratch();
    const result = runSetup(scratch, { FAKE_DOCKER_UP_STATUS: "1" });

    expect(result.status).not.toBe(0);
    expect(existsSync(join(scratch.root, ".env"))).toBe(true);
    expect(result.stderr).toContain("docker compose up -d --build --wait");
    const before = readFileSync(join(scratch.root, ".env"));
    expect(runSetup(scratch).status).not.toBe(0);
    expect(readFileSync(join(scratch.root, ".env")).equals(before)).toBe(true);
    expect(dockerCalls(scratch).some((call) => call.includes("compose") && call.includes("up -d --build --wait"))).toBe(true);
  });
});
