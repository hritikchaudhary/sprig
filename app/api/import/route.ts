import { revalidatePath } from "next/cache";
import { getOptionalUserId } from "@/lib/tenant";
import { isSameOriginRequest } from "@/lib/authGuard";
import { err, ok } from "@/lib/result";
import { changedGarden, inspectBackup, maxBackup, restoreBackup } from "@/lib/backup";

const maxRequest = maxBackup + 65536;
const tooLarge = () => Response.json(err("Backup exceeds 100 MB."), { status: 413 });

export async function POST(req: Request) {
  // This route owns the upload stream. Verify a real session and origin
  // before reading a byte, even for requests without Content-Length.
  const userId = await getOptionalUserId();
  if (!userId) return Response.json(err("Sign in again."), { status: 401 });
  if (!isSameOriginRequest(req)) return Response.json(err("Open backup settings in Sprig."), { status: 403 });
  if (Number(req.headers.get("content-length")) > maxRequest) return tooLarge();
  if (!req.body || !req.headers.get("content-type")?.startsWith("multipart/form-data;")) {
    return Response.json(err("Choose a backup ZIP."), { status: 400 });
  }
  let length = 0;
  const limited = req.body.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        length += chunk.byteLength;
        if (length > maxRequest) controller.error(new Error("Upload too large"));
        else controller.enqueue(chunk);
      },
    }),
  );
  const form = await new Response(limited, { headers: { "content-type": req.headers.get("content-type")! } })
    .formData()
    .catch(() => null);
  if (length > maxRequest) return tooLarge();
  const file = form?.get("file");
  if (!(file instanceof File) || form?.getAll("file").length !== 1)
    return Response.json(err("Choose one ZIP up to 100 MB."), { status: 400 });
  if (file.size > maxBackup) return tooLarge();
  const checked = await inspectBackup(Buffer.from(await file.arrayBuffer()), userId);
  if (!checked.ok) return Response.json(checked, { status: 400 });
  if (form.get("action") !== "replace") return Response.json(ok(checked.data.summary));
  if (form.get("confirmation") !== checked.data.summary.confirmation)
    return Response.json(err(changedGarden), { status: 409 });
  const result = await restoreBackup(checked.data, userId);
  if (result.ok) revalidatePath("/", "layout");
  return Response.json(result, {
    status: result.ok ? 200 : result.error.startsWith(changedGarden) ? 409 : 500,
  });
}
