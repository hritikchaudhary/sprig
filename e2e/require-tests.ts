import type { Reporter, TestCase, TestResult } from "@playwright/test/reporter";

export default class RequiredTests implements Reporter {
  skipped = false;
  onTestEnd(test: TestCase, result: TestResult) {
    if (result.status === "skipped" || test.expectedStatus !== "passed") {
      console.error("A required browser case was skipped or marked as failing", test.title);
      this.skipped = true;
    }
  }
  async onEnd() {
    if (this.skipped) return { status: "failed" as const };
  }
}
