import { isSingleUser } from "@/lib/mode";
import { err } from "@/lib/result";
import { auth } from "@/lib/auth";
import { toNextJsHandler } from "better-auth/next-js";

// Better Auth needs the Node.js runtime (uses node:crypto + the pg pool).
export const runtime = "nodejs";

const handlers = toNextJsHandler(auth);
function disabled() {
  return Response.json(err("Accounts are disabled in single-user mode."), { status: 404 });
}
export async function GET(request: Request) {
  if (isSingleUser() && new URL(request.url).pathname !== "/api/auth/get-session") return disabled();
  return handlers.GET(request);
}
export async function POST(request: Request) {
  if (isSingleUser()) return disabled();
  return handlers.POST(request);
}
