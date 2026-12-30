import "server-only";
import { and, desc, eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import {
  careLog,
  notes as notesTable,
  plants,
  rooms,
  schedules,
  settings,
  species,
  tasks as tasksTable,
} from "@/db/schema";

const DAY = 24 * 60 * 60 * 1000;

function relativeDays(ms: number, now = Date.now()): string {
  const d = (ms - now) / DAY;
  if (d > 0) return `in ${Math.round(d)}d`;
  return `${Math.abs(Math.round(d))}d ago`;
}

/**
 * Build a structured text snapshot of everything the AI should know about a
 * plant. Used by chat and optimize. The shape is plain text so it slots into
 * a system prompt cleanly.
 */
export async function buildPlantContext(userId: string, plantId: string): Promise<string | null> {
  const [rowResult, recentLog, plantSchedules, customTasks, recentNotes] = await Promise.all([
    unscopedDb
      .select({
        plant: plants,
        species,
        room: rooms,
        experience: settings.experienceLevel,
        units: settings.units,
      })
      .from(plants)
      .leftJoin(settings, eq(settings.userId, userId))
      .leftJoin(species, eq(species.id, plants.speciesId))
      .leftJoin(rooms, and(eq(rooms.id, plants.roomId), eq(rooms.userId, userId)))
      .where(and(eq(plants.id, plantId), eq(plants.userId, userId)))
      .limit(1),
    unscopedDb
      .select()
      .from(careLog)
      .where(and(eq(careLog.plantId, plantId), eq(careLog.userId, userId)))
      .orderBy(desc(careLog.occurredAt))
      .limit(30),
    unscopedDb
      .select()
      .from(schedules)
      .where(and(eq(schedules.plantId, plantId), eq(schedules.userId, userId))),
    unscopedDb
      .select()
      .from(tasksTable)
      .where(and(eq(tasksTable.plantId, plantId), eq(tasksTable.userId, userId)))
      .orderBy(desc(tasksTable.dueAt))
      .limit(10),
    unscopedDb
      .select()
      .from(notesTable)
      .where(and(eq(notesTable.plantId, plantId), eq(notesTable.userId, userId)))
      .orderBy(desc(notesTable.occurredAt))
      .limit(5),
  ]);
  const row = rowResult[0];
  if (!row) return null;

  const ageDays = row.plant.acquisitionDate
    ? Math.floor((Date.now() - row.plant.acquisitionDate) / DAY)
    : null;

  const species_ = row.species;

  const sections: string[] = [
    `Gardener preferences: ${row.experience ?? "beginner"} detail, volumes in ${row.units === "oz" ? "US fluid ounces" : "milliliters"}.`,
  ];

  // --- Identity
  sections.push(
    [
      `# Plant`,
      `Nickname: ${row.plant.nickname}${row.plant.emoji ? ` ${row.plant.emoji}` : ""}`,
      species_?.canonicalName ? `Species: ${species_.canonicalName}` : null,
      species_?.commonName ? `Common name: ${species_.commonName}` : null,
      species_?.family ? `Family: ${species_.family}` : null,
      row.room ? `Room: ${row.room.name}${row.room.lightLevel ? ` (${row.room.lightLevel})` : ""}` : null,
      `Estimated care score (not a diagnosis): ${row.plant.healthScore ?? 80}/100`,
      ageDays != null ? `Owned: ${ageDays} days` : null,
      row.plant.acquisitionSource ? `Source: ${row.plant.acquisitionSource}` : null,
    ]
      .filter(Boolean)
      .join("\n"),
  );

  // --- Conditions
  const cond = [
    row.plant.lightCondition ? `Light: ${row.plant.lightCondition}` : null,
    row.plant.potType ? `Pot: ${row.plant.potType}` : null,
    row.plant.potDiameterCm ? `Pot Ø: ${row.plant.potDiameterCm}cm` : null,
    row.plant.soilMix ? `Soil mix: ${row.plant.soilMix}` : null,
  ].filter(Boolean);
  if (cond.length) sections.push(`# Conditions\n${cond.join("\n")}`);

  // --- Species care norms
  if (species_) {
    const careLines = [
      species_.waterFreqDays ? `Water: every ${species_.waterFreqDays}d (typical)` : null,
      species_.fertilizeFreqDays ? `Fertilize: every ${species_.fertilizeFreqDays}d (typical)` : null,
      species_.repotFreqDays ? `Repot: every ${species_.repotFreqDays}d (typical)` : null,
      species_.pruneFreqDays ? `Prune: every ${species_.pruneFreqDays}d (typical)` : null,
      species_.mistFreqDays ? `Mist: every ${species_.mistFreqDays}d (typical)` : null,
      species_.rotateFreqDays ? `Rotate: every ${species_.rotateFreqDays}d (typical)` : null,
      species_.lightRequirement ? `Needs: ${species_.lightRequirement} light` : null,
      species_.soilPreference ? `Prefers: ${species_.soilPreference}` : null,
      species_.toxicity ? `Toxicity: ${species_.toxicity}` : null,
    ].filter(Boolean);
    if (careLines.length) sections.push(`# Species care norms\n${careLines.join("\n")}`);

    if (species_.commonIssues && Array.isArray(species_.commonIssues) && species_.commonIssues.length) {
      const issues = (species_.commonIssues as { issue: string; cause: string; fix: string }[])
        .slice(0, 5)
        .map((it) => `- ${it.issue} — ${it.cause}. Fix: ${it.fix}`)
        .join("\n");
      sections.push(`# Known issues for this species\n${issues}`);
    }
  }

  // --- Current schedules (configured by user, possibly drifted from species norms)
  if (plantSchedules.length) {
    const lines = plantSchedules.map((s) => {
      const last = s.lastCompletedAt ? `last ${relativeDays(s.lastCompletedAt)}` : "never logged";
      const enabled = s.enabled ? "" : " (DISABLED)";
      return `- ${s.taskType}: every ${s.intervalDays}d, next ${relativeDays(s.nextDueAt)}, ${last}${enabled}`;
    });
    sections.push(`# Configured schedules\n${lines.join("\n")}`);
  } else {
    sections.push(`# Configured schedules\n(none — needs setup)`);
  }

  // --- Custom tasks (open)
  const openTasks = customTasks.filter((t) => !t.completedAt);
  if (openTasks.length) {
    sections.push(
      `# Open one-off tasks\n${openTasks
        .map((t) => `- ${t.title} (due ${relativeDays(t.dueAt)})${t.body ? ` — ${t.body}` : ""}`)
        .join("\n")}`,
    );
  }

  // --- Care log (last 30 days)
  if (recentLog.length) {
    const lines = recentLog.map((e) => {
      const when = new Date(e.occurredAt).toISOString().slice(0, 10);
      const verb = e.action === "done" ? "did" : e.action;
      const tail = e.reason ? ` (${e.reason})` : e.snoozeDays ? ` (+${e.snoozeDays}d)` : "";
      return `- ${when} ${verb} ${e.taskType}${tail}`;
    });
    sections.push(`# Care log (last 30 days, newest first)\n${lines.join("\n")}`);
  } else {
    sections.push(`# Care log\n(nothing logged yet in the last 30 days)`);
  }

  // --- Notes
  if (recentNotes.length) {
    sections.push(
      `# Recent notes\n${recentNotes
        .map((n) => `- ${new Date(n.occurredAt).toISOString().slice(0, 10)}: ${n.body.slice(0, 200)}`)
        .join("\n")}`,
    );
  }

  // --- Plant-level notes
  if (row.plant.notes) {
    sections.push(`# Plant notes\n${row.plant.notes}`);
  }

  return sections.join("\n\n");
}
