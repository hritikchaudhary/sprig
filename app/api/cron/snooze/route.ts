import { and, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { schedules, taskTypes, type TaskType } from "@/db/schema";
import { verifySharedSecret, verifyActionToken } from "@/lib/authGuard";
import { recordCare, refreshCare } from "@/lib/care";
import { err } from "@/lib/result";

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body) return Response.json(err("Invalid request."), { status: 400 });
  const admin = verifySharedSecret(req);
  const input = admin ? body : typeof body.token === "string" && verifyActionToken(body.token);
  if (!input || (!admin && (!input.userId || !input.scheduleId || !input.revision))) {
    return Response.json(err("Open Sprig to refresh this reminder."), { status: 403 });
  }
  const { plantId, taskType, days } = input;
  if (typeof plantId !== "string" || !taskTypes.includes(taskType) || ![1, 3, 7].includes(days)) {
    return Response.json(err("Invalid snooze."), { status: 400 });
  }
  const rows = await unscopedDb
    .select()
    .from(schedules)
    .where(
      and(
        eq(schedules.plantId, plantId),
        eq(schedules.taskType, taskType as TaskType),
        input.scheduleId ? eq(schedules.id, input.scheduleId) : undefined,
        input.userId ? eq(schedules.userId, input.userId) : undefined,
      ),
    );
  const row = rows[0];
  if (rows.length !== 1 || !row?.userId) return Response.json(err("Schedule not found."), { status: 404 });
  const result = await recordCare(row.userId, {
    plantId,
    taskType,
    action: "snooze",
    snoozeDays: days,
    scheduleId: row.id,
    revision: input.revision ?? row.revision,
  });
  refreshCare(plantId);
  return Response.json(result, { status: result.ok ? 200 : 409 });
}
