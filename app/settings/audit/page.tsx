import { desc, eq } from "drizzle-orm";
import { requireUserId } from "@/lib/tenant";
import { unscopedDb as db } from "@/lib/db";
import { failureDescription } from "@/lib/ai/provider-failure";
import { featureNames } from "@/lib/ai/catalog";
import { auditLog, type CallSite } from "@/db/schema";
import { SettingsShell } from "@/components/settings/SettingsShell";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import { format } from "date-fns";

export const metadata = { title: "AI activity" };

export default async function AuditPage() {
  const rows = await db
    .select()
    .from(auditLog)
    .where(eq(auditLog.userId, await requireUserId()))
    .orderBy(desc(auditLog.createdAt))
    .limit(100);
  return (
    <SettingsShell title="AI activity">
      <Card>
        <ul className="divide-y divide-(--color-border)">
          {rows.map((r) => (
            <li key={r.id} className="p-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-[14px] font-medium">
                  {featureNames[r.callSite as CallSite] ?? r.callSite}
                </p>
                <Chip tone={r.success ? "leaf" : "warn"}>{r.success ? "Success" : "Failed"}</Chip>
              </div>
              <p className="mt-1 wrap-anywhere text-[12px] text-(--color-ink-muted)">
                {r.provider} · {r.model}
                {r.latencyMs ? ` · ${r.latencyMs} ms` : ""}
                {r.promptTokens ? ` · ${r.promptTokens} tokens in, ${r.completionTokens ?? 0} out` : ""}
              </p>
              {!r.success && (
                <p className="mt-1 text-[12px] text-(--color-warn-500)">
                  {failureDescription(r.errorMessage)}
                </p>
              )}
              <p className="mt-1 text-[11px] text-(--color-ink-subtle)">
                {format(new Date(r.createdAt), "yyyy-MM-dd HH:mm:ss")}
              </p>
            </li>
          ))}
          {rows.length === 0 && (
            <li className="p-6 text-center text-[13px] text-(--color-ink-muted)">No AI calls yet.</li>
          )}
        </ul>
      </Card>
    </SettingsShell>
  );
}
