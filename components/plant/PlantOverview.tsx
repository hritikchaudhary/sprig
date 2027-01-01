import { EditPlantLink } from "./EditPlantLink";
import { format } from "date-fns";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { QuickLogTile } from "@/components/today/QuickLogTile";
import { DiagnoseDialog } from "@/components/plant/DiagnoseDialog";
import { CustomTasks } from "@/components/plant/CustomTasks";
import { PropagationCard } from "@/components/plant/PropagationCard";
import { SafetyBadge } from "@/components/plant/SafetyBadge";
import { careDayLabel } from "@/lib/calendar";
import type { Plant, Schedule, Species, TaskRow } from "@/db/schema";
import { CareIcon, taskLabels } from "@/components/today/CareKind";
import { CareRows } from "@/components/today/CareRows";
import { TaskPlanner } from "@/components/calendar/TaskPlanner";
import Link from "next/link";
import { nowMs } from "@/lib/queries";

export function PlantOverview({
  plant,
  species,
  schedules,
  customTasks,
  propagationChildren = [],
  journal,
  aiEnabled = true,
  petSafety = true,
}: {
  journal: React.ReactNode;
  plant: Plant;
  species: Species | null;
  schedules: Schedule[];
  customTasks: TaskRow[];
  propagationChildren?: {
    id: string;
    nickname: string;
    propagationStage: string | null;
  }[];
  aiEnabled?: boolean;
  petSafety?: boolean;
}) {
  const upcoming = schedules.filter((s) => s.enabled).sort((a, b) => a.nextDueAt - b.nextDueAt);
  const now = nowMs();
  const today = format(now, "yyyy-MM-dd");
  const active = plant.archivedAt == null;
  const preview = {
    id: plant.id,
    nickname: plant.nickname,
    heroPhotoId: plant.heroPhotoId,
    emoji: plant.emoji,
  };
  return (
    <>
      {active && (
        <>
          <div className="between subheading">
            <h3>Next care</h3>
            <TaskPlanner plants={[{ id: plant.id, nickname: plant.nickname }]} date={today} fixed inline />
          </div>
          {upcoming.length > 0 ? (
            <CareRows label="Next care">
              {upcoming.map((s) => {
                const action = s.customLabel || taskLabels[s.taskType];
                const when = careDayLabel(s.nextDueAt, now);
                const late = when.endsWith("overdue");
                const date = late
                  ? when
                  : when === "today"
                    ? "Today"
                    : when === "tomorrow"
                      ? "Tomorrow"
                      : format(s.nextDueAt, "MMM d");
                return (
                  <li key={s.id} className="task singletask">
                    <Link
                      replace
                      className="plantref"
                      href={`/plants/${plant.id}?tab=care#schedule-${encodeURIComponent(s.id)}`}
                    >
                      <span className={`taskicon ${s.taskType}`}>
                        <CareIcon type={s.taskType} size={24} />
                      </span>
                      <span className="min">
                        <span className="title">{action}</span>
                        <span className={late ? "meta danger" : "meta"}>
                          <time
                            dateTime={format(s.nextDueAt, "yyyy-MM-dd")}
                            title={format(s.nextDueAt, "PPP")}
                          >
                            {date}
                          </time>
                        </span>
                      </span>
                    </Link>
                    <QuickLogTile
                      plantId={plant.id}
                      plantName={plant.nickname}
                      cover={preview}
                      scheduleId={s.id}
                      revision={s.revision}
                      label={s.customLabel}
                      intervalDays={s.intervalDays}
                      dueAt={s.nextDueAt}
                      taskType={s.taskType}
                    />
                  </li>
                );
              })}
            </CareRows>
          ) : (
            <p className="muted">
              {schedules.length ? "All schedules are paused." : "No active schedules yet."}{" "}
              <Link replace className="underline" href={`/plants/${plant.id}?tab=care`}>
                {schedules.length ? "Review schedules" : "Set a schedule"}
              </Link>
            </p>
          )}
        </>
      )}
      {journal}
      <div className="gap journal-sections wrap-anywhere">
        {active && (
          <>
            <CustomTasks today={today} plantName={plant.nickname} plantId={plant.id} tasks={customTasks} />
            {plant.healthScore != null && (
              <div className="option">
                <div>
                  <h3>Care estimate · {plant.healthScore}/100</h3>
                  <p className="meta">Based on recorded care. Check the plant itself for signs of illness.</p>
                </div>
              </div>
            )}
            {aiEnabled && <DiagnoseDialog plantId={plant.id} nickname={plant.nickname} />}
            <PropagationCard plant={plant} cuttings={propagationChildren} />
          </>
        )}
        <Card>
          <CardHeader className="between">
            <CardTitle>About</CardTitle>
            <EditPlantLink id={plant.id} section="details" />
          </CardHeader>
          <CardBody>
            <dl className="grid grid-cols-2 gap-y-3 text-[14px]">
              <dt className="text-(--color-ink-muted)">Species</dt>
              <dd className="text-right">
                <div>{species?.commonName ?? "—"}</div>
                {species?.canonicalName && (
                  <div className="text-[12px] italic text-(--color-ink-subtle)">{species.canonicalName}</div>
                )}
              </dd>
              <dt className="text-(--color-ink-muted)">Family</dt>
              <dd className="text-right">{species?.family ?? "—"}</dd>
              <dt className="text-(--color-ink-muted)">Pot</dt>
              <dd className="text-right">
                {plant.potType ?? "—"}
                {plant.potDiameterCm ? ` · ${plant.potDiameterCm}cm` : ""}
              </dd>
              <dt className="text-(--color-ink-muted)">Light</dt>
              <dd className="text-right">{plant.lightCondition ?? "—"}</dd>
              {plant.placement === "outdoor" && (
                <>
                  <dt className="text-(--color-ink-muted)">Placement</dt>
                  <dd className="text-right">🌳 Outdoor</dd>
                </>
              )}
              {species && petSafety && (
                <>
                  <dt className="text-(--color-ink-muted)">Safety</dt>
                  <dd className="flex justify-end">
                    <SafetyBadge toxicity={species.toxicity} />
                  </dd>
                </>
              )}
              <dt className="text-(--color-ink-muted)">Soil</dt>
              <dd className="text-right">{plant.soilMix ?? "—"}</dd>
              <dt className="text-(--color-ink-muted)">Source</dt>
              <dd className="text-right capitalize">{plant.acquisitionSource ?? "—"}</dd>
              <dt className="text-(--color-ink-muted)">Since</dt>
              <dd className="text-right">
                {plant.acquisitionDate != null ? format(plant.acquisitionDate, "MMM d, yyyy") : "—"}
              </dd>
            </dl>
          </CardBody>
        </Card>

        {plant.notes && (
          <Card>
            <CardHeader>
              <CardTitle>Notes</CardTitle>
            </CardHeader>
            <CardBody>
              <p className="text-[14px] leading-relaxed whitespace-pre-wrap">{plant.notes}</p>
            </CardBody>
          </Card>
        )}
      </div>
    </>
  );
}
