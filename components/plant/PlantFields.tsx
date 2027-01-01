import type { Plant } from "@/db/schema";
import { cn } from "@/lib/utils";

type Source = NonNullable<Plant["acquisitionSource"]>;

export function PlantSource({
  value,
  onChange,
  onClear,
}: {
  value: Source | null;
  onChange: (value: Source) => void;
  onClear?: () => void;
}) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 text-sm font-bold">How did you get this plant?</legend>
      <div className="flex flex-wrap gap-2">
        {(["bought", "gifted", "propagated", "found", "other"] as const).map((source) => (
          <button
            type="button"
            key={source}
            aria-pressed={value === source}
            onClick={() => onChange(source)}
            className={cn(
              "rounded-full px-3 min-h-11 text-sm font-medium transition capitalize",
              value === source ? "bg-(--tint) text-(--pine)" : "bg-(--color-surface) hairline",
            )}
          >
            {source[0].toUpperCase() + source.slice(1)}
          </button>
        ))}
        {onClear && (
          <button className="link min-h-11 px-2" type="button" disabled={!value} onClick={onClear}>
            Clear source
          </button>
        )}
      </div>
    </fieldset>
  );
}

export function PlantRoom({
  rooms,
  value,
  onChange,
}: {
  rooms: { id: string; name: string }[];
  value: string | null;
  onChange: (room: string | null) => void;
}) {
  if (!rooms.length) return null;
  if (rooms.length === 1)
    return (
      <fieldset className="mt-3 min-w-0 text-sm font-bold">
        <legend>Room</legend>
        <div className="mt-1.5 flex flex-wrap gap-2">
          {[{ id: "", name: "Unassigned" }, rooms[0]].map((room) => (
            <label
              key={room.id}
              className="flex min-h-11 min-w-0 items-center gap-2 rounded-full px-3 hairline cursor-pointer wrap-anywhere has-checked:bg-(--tint)"
            >
              <input
                className="size-4 shrink-0 accent-(--pine)"
                type="radio"
                name="room"
                value={room.id}
                checked={(value ?? "") === room.id}
                onChange={() => onChange(room.id || null)}
              />
              {room.name}
            </label>
          ))}
        </div>
      </fieldset>
    );
  return (
    <label className="field">
      Room
      <select name="room" value={value ?? ""} onChange={(event) => onChange(event.target.value || null)}>
        <option value="">Unassigned</option>
        {rooms.map((room) => (
          <option key={room.id} value={room.id}>
            {room.name}
          </option>
        ))}
      </select>
    </label>
  );
}
