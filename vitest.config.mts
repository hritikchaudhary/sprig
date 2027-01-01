import { defineConfig } from "vitest/config";

// Resolve "server-only"/"client-only" to a harmless stub so modules that
// import them can be exercised under Node in tests.
const emptyModule = new URL("./test/empty-module.ts", import.meta.url).pathname;

export default defineConfig({
  resolve: {
    // Vite 8 resolves tsconfig `paths` (the "@/*" alias) natively — no plugin.
    tsconfigPaths: true,
    alias: {
      "server-only": emptyModule,
      "client-only": emptyModule,
    },
  },
  test: {
    environment: "node",
    globals: true,
    allowOnly: !process.env.CI,
    reporters: process.env.CI
      ? [
          "default",
          {
            onTestRunEnd(modules) {
              for (const file of modules) {
                const tests = [...file.children.allTests()];
                if (!tests.length || tests.some((test) => test.result().state === "skipped")) {
                  throw new Error("Required tests missing or skipped in " + file.relativeModuleId);
                }
              }
            },
          },
        ]
      : ["default"],
    setupFiles: ["./test/setup.ts"],
    // Migrate the shared test database once, before any file — avoids the
    // parallel-migrate race when multiple integration suites run together.
    globalSetup: ["./test/global-setup.ts"],
    include: ["test/**/*.{test,spec}.{ts,tsx}"],
  },
});
