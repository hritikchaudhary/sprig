import { getOptionalUserId } from "@/lib/tenant";
import { isSameOriginRequest } from "@/lib/authGuard";
import { exportBackup } from "@/lib/backup";
import { err } from "@/lib/result";
import { captureError } from "@/lib/logger";

export async function GET(req: Request) {
  const userId = await getOptionalUserId();
  if (!userId) return Response.json(err("Sign in again."), { status: 401 });
  if (!isSameOriginRequest(req)) return Response.json(err("Open backup settings in Sprig."), { status: 403 });
  try {
    const result = await exportBackup(userId);
    if (!result.ok) return Response.json(result, { status: 422 });
    return new Response(new Uint8Array(result.data), {
      headers: {
        "Content-Type": "application/zip",
        "Cache-Control": "private, no-store",
        "Content-Disposition": `attachment; filename="plants-${new Date().toISOString().slice(0, 10)}.zip"`,
      },
    });
  } catch {
    captureError(new Error("Backup export failed"), { scope: "backup.export" });
    return Response.json(err("Could not export the complete garden. Check storage and try again."), {
      status: 500,
    });
  }
}
