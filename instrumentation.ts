import { captureError } from "@/lib/logger";

// Mirror of Next 16's `Instrumentation.onRequestError` parameter shape. We type
// it locally rather than importing the namespace from "next" because this build
// does not re-export it from the package root; the contract is stable per the
// instrumentation.js file-convention docs.
type RequestErrorRequest = Readonly<{
  path: string;
  method: string;
  headers: Record<string, string | string[] | undefined>;
}>;

type RequestErrorContext = Readonly<{
  routerKind: "Pages Router" | "App Router";
  routePath: string;
  routeType: "render" | "route" | "action" | "proxy";
  revalidateReason: "on-demand" | "stale" | undefined;
}>;

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;

  const { startNode } = await import("@/lib/startup");
  await startNode();
}

export function onRequestError(
  err: unknown,
  _request: RequestErrorRequest,
  context: RequestErrorContext,
): void {
  captureError(err, { scope: "request", phase: context.routeType });
}
