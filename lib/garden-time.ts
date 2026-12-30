// A garden uses the server's configured TZ. Convert the instant to its civil
// date first, then add calendar days on a UTC calendar to avoid DST offsets.
export function gardenDay(ms: number, zone: string, days = 0) {
  const parts = new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    timeZone: zone,
  }).formatToParts(ms);
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const day = new Date(0);
  day.setUTCFullYear(part("year"), part("month") - 1, part("day") + days);
  return day.toISOString().slice(0, 10);
}

export function gardenDate(ms: number, zone: string, days = 0) {
  return new Intl.DateTimeFormat("en", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(new Date(gardenDay(ms, zone, days) + "T00:00:00Z"));
}

export function gardenTimestamp(ms: number, zone: string) {
  const time = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone: zone,
  }).format(ms);
  return gardenDate(ms, zone) + " · " + time;
}
