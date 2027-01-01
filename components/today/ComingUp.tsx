"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { PlantPhoto, type PhotoPlant } from "@/components/plant/PlantPhoto";
import { Glyph } from "@/components/ui/Glyph";
import type { TaskType } from "@/db/schema";
import { CareIcon, taskLabels } from "./CareKind";

type Slot = { id: string; plant: PhotoPlant; room: string; label: string | null; type: TaskType };
export type PreviewDay = {
  date: string;
  name: string;
  weekday: string;
  label: string;
  relative: string;
  items: Slot[];
};

export function ComingUp({ days, count, primary }: { days: PreviewDay[]; count: number; primary: boolean }) {
  const [peek, setPeek] = useState<number | null>(null);
  const dayButton = useRef<HTMLButtonElement>(null);
  const selected = days[peek ?? 0];
  const href = `/calendar?m=${selected.date.slice(0, 7)}&d=${selected.date}`;
  const groups = peek !== null ? [selected] : days.filter((day) => day.items.length).slice(0, 2);
  return (
    <aside className="upcoming" aria-label="Upcoming care">
      <div className="between">
        <h2>{primary ? "Upcoming" : "Coming up"}</h2>
        <Link href={href} className="icon" aria-label="Open calendar" title="Open calendar">
          <Glyph name="calendar" size={21} />
        </Link>
      </div>
      <div className="week" role="group" aria-label="Next seven days">
        {days.slice(0, 7).map((day, i) => {
          const tasks = i === 0 ? count : day.items.length;
          const name = `${day.name}, ${tasks} task${tasks === 1 ? "" : "s"}`;
          const content = (
            <>
              <small>{day.weekday}</small>
              <strong>{Number(day.date.slice(-2))}</strong>
              <i />
            </>
          );
          return (
            <button
              key={day.date}
              ref={peek === i ? dayButton : undefined}
              type="button"
              className={tasks ? "" : "vacant"}
              aria-label={name}
              title={name}
              aria-current={i === 0 ? "date" : undefined}
              aria-pressed={i === peek}
              onClick={() => setPeek(i === peek ? null : i)}
            >
              {content}
            </button>
          );
        })}
      </div>
      <span className="sr-only" role="status">
        {peek !== null ? selected.name + " selected" : "Upcoming days"}
      </span>
      {groups.length ? (
        groups.map((day) => (
          <div key={day.date}>
            <div className="avtitle between">
              <time dateTime={day.date}>
                {peek === 0 ? "Today" : day.label}
                {primary && peek !== 0 && <span> · {day.relative}</span>}
              </time>
              {peek !== null && (
                <button
                  className="link"
                  onClick={() => {
                    dayButton.current?.focus();
                    setPeek(null);
                  }}
                >
                  Show all
                </button>
              )}
            </div>
            {peek === 0 && count ? (
              <a href="#caretitle" className="link">
                View today’s care ({count})
              </a>
            ) : day.items.length ? (
              day.items.map(({ plant, id, room, type, label }) => (
                <Link key={id} href={`/plants/${plant.id}`} className="mini">
                  <PlantPhoto plant={plant} />
                  <span className="grow">
                    <span className="title ellipsis" title={plant.nickname}>
                      {plant.nickname}
                    </span>
                    <span className="meta ellipsis">{room}</span>
                  </span>
                  <span className={`act in-${type}`}>
                    <CareIcon type={type} size={17} />
                    <span className="ellipsis">{label || taskLabels[type]}</span>
                  </span>
                </Link>
              ))
            ) : (
              <p className="muted rest">No care scheduled.</p>
            )}
          </div>
        ))
      ) : (
        <div className="empty">
          <Glyph name="garden" size={32} />
          <h3>A quiet week</h3>
          <p>No upcoming tasks.</p>
        </div>
      )}
      {peek !== null && (
        <Link className="link" href={href}>
          Open day in Calendar
        </Link>
      )}
    </aside>
  );
}
