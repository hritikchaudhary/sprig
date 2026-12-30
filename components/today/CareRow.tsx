import Link from "next/link";
import { PlantPhoto, type PhotoPlant } from "@/components/plant/PlantPhoto";
import { CareKind } from "./CareKind";
import { QuickLogTile, type CareTarget } from "./QuickLogTile";

export function CareRow({
  plant,
  room,
  date,
  overdue,
  ...target
}: Omit<CareTarget, "plantId" | "plantName"> & {
  plant: PhotoPlant;
  room: string;
  date: string;
  overdue?: string;
}) {
  return (
    <li className="task">
      <Link href={`/plants/${plant.id}`} className="plantref">
        <PlantPhoto plant={plant} />
        <div className="min">
          <span className="title ellipsis" title={plant.nickname}>
            {plant.nickname}
          </span>
          <span className="meta">
            <span className="ellipsis">{room}</span>
            {overdue && (
              <>
                <span className="sep">·</span>
                <span className="danger">{overdue}</span>
              </>
            )}
          </span>
          <span className="sr-only">Due {date}</span>
          <CareKind type={target.taskType} label={target.label} compact />
        </div>
      </Link>
      <span className="actiontype">
        <CareKind type={target.taskType} label={target.label} />
      </span>
      <QuickLogTile
        cover={{ id: plant.id, nickname: plant.nickname, heroPhotoId: plant.heroPhotoId, emoji: plant.emoji }}
        plantId={plant.id}
        plantName={plant.nickname}
        {...target}
      />
    </li>
  );
}
