import "server-only";
import { unscopedDb } from "@/lib/db";
import { auditLog } from "@/db/schema";
import type { ProviderFailure } from "./provider-failure";
import { captureError } from "@/lib/logger";

export type AuditFields = {
  userId: string;
  callSite: string;
  provider: string;
  model: string;
  credentialId?: string | null;
  plantId?: string | null;
  success: boolean;
  failure?: ProviderFailure;
  promptTokens?: number | null;
  completionTokens?: number | null;
  latencyMs?: number | null;
};

export async function recordAuditEntry(fields: AuditFields) {
  try {
    await unscopedDb.insert(auditLog).values({
      userId: fields.userId,
      callSite: fields.callSite,
      provider: fields.provider,
      model: fields.model,
      credentialId: fields.credentialId ?? null,
      plantId: fields.plantId ?? null,
      success: fields.success,
      errorMessage: fields.success ? null : fields.failure ?? "unknown",
      promptTokens: fields.promptTokens ?? null,
      completionTokens: fields.completionTokens ?? null,
      latencyMs: fields.latencyMs ?? null,
    });
  } catch (err) {
    captureError(err, { scope: "audit" });
  }
}
