import { runTick } from "@/lib/scheduler";
import { verifySharedSecret } from "@/lib/authGuard";
import { captureError } from "@/lib/logger";
import { err } from "@/lib/result";

export async function POST(req: Request) {
  if (!verifySharedSecret(req)) return Response.json(err("Forbidden"), { status: 403 });
  try {
    // Preserve the existing summary format used by external schedulers.
    return Response.json(await runTick());
  } catch (error) {
    captureError(error, { scope: "cron.tick" });
    return Response.json(err("Could not run scheduled care. Check the installation settings."), {
      status: 500,
    });
  }
}

export { POST as GET };
