import { z } from "zod";
import { providerTypes } from "@/db/schema";
import { listProviderModels } from "@/lib/actions/providers";
import { readLookup } from "@/lib/lookup-request";

const fields = z.strictObject({
  provider: z.enum(providerTypes),
  credentialId: z.string().min(1).max(200).optional(),
  baseUrl: z.string().max(2048).optional(),
  apiKey: z.string().max(8192).optional(),
});

// A slow discovery request must not hold up Save or Continue without AI.
// The action also checks AI preferences, ownership and the stored key's endpoint.
export async function POST(req: Request) {
  const input = await readLookup(req, fields, 16384, "Check the provider, key and URL.");
  if (input instanceof Response) return input;
  const result = await listProviderModels(input, req.signal);
  return Response.json(result, {
    status: result.ok ? 200 : 400,
    headers: { "Cache-Control": "private, no-store" },
  });
}
