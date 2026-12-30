import Link from "next/link";
import { format, differenceInCalendarDays } from "date-fns";
import { PawPrint } from "lucide-react";
import { taskTypes } from "@/lib/intervals";
import { type GardenRow, nowMs } from "@/lib/queries";
import { plantSafety } from "@/lib/safety";
import { relativeTime } from "@/lib/utils";
import { CareIcon, taskLabels } from "@/components/today/CareKind";
import { PlantPhoto } from "./PlantPhoto";

function NextCare({ row: { plant, care }, now }: { row: GardenRow; now: number }) {
  if (plant.archivedAt != null) return <span className="nextcare">Archived</span>;
  if (care.nextDueAt == null) return <span className="nextcare">Set up care</span>;
  const kind = taskTypes.find((type) => type === care.nextTaskType) ?? "custom";
  const task = care.taskLabel || taskLabels[kind];
  const days = differenceInCalendarDays(care.nextDueAt, now);
  const day =
    days < 0 ? "overdue" : days === 0 ? "today" : days === 1 ? "tomorrow" : format(care.nextDueAt, "MMM d");
  return (
    <span
      className={days <= 0 ? "nextcare now" : "nextcare"}
      title={task + " · " + format(care.nextDueAt, "PPP")}
    >
      <CareIcon type={kind} />
      <span className="ellipsis">
        {task} {day}
      </span>
    </span>
  );
}

export function GardenGrid({
  rows,
  petSafety = true,
  view = "grid",
}: {
  rows: GardenRow[];
  petSafety?: boolean;
  view?: "grid" | "list";
}) {
  const now = nowMs();
  return (
    <div className={`garden ${view}`}>
      {rows.map((row) => {
        const { plant, room, species } = row;
        const score = plant.healthScore;
        const latin = species?.canonicalName ?? species?.commonName;
        const toxic = petSafety && plantSafety(species?.toxicity).level === "toxic";
        return (
          <Link
            key={plant.id}
            href={`/plants/${plant.id}`}
            className="plantcard"
            title={[plant.nickname, latin].filter(Boolean).join(" · ")}
          >
            <div className="cover-wrap">
              <PlantPhoto plant={plant} size={view === "grid" ? "card" : "thumb"} />
              {toxic && (
                <span className="pet-warning" role="img" aria-label="Toxic to pets" title="Toxic to pets">
                  <PawPrint size={16} />
                </span>
              )}
              {score != null && (
                <span
                  role="img"
                  aria-label={`Estimated health ${score} out of 100`}
                  title={`Estimated health ${score}/100`}
                  className={score < 70 ? "health-flag" : "health-line"}
                >
                  {score < 70 ? `Est. ${score}` : ""}
                </span>
              )}
            </div>
            <div className="cardtext">
              <h3 className="title ellipsis">{plant.nickname}</h3>
              <div className="meta ellipsis">
                {room?.name ?? "Unassigned"}
                <span className={view === "grid" ? "sr-only" : "max-[736px]:sr-only"}>
                  {latin && " · " + latin}
                  {view === "list" && " · Updated " + relativeTime(plant.updatedAt)}
                </span>
              </div>
            </div>
            <NextCare row={row} now={now} />
          </Link>
        );
      })}
    </div>
  );
}
