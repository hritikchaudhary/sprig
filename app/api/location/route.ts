import { z } from "zod";
import { readLookup } from "@/lib/lookup-request";
import { err, ok } from "@/lib/result";
import type { CityMatch } from "@/lib/location";

const search = z.strictObject({ query: z.string().trim().min(2).max(200) });
const place = z.object({
  name: z.string().trim().min(1).max(200),
  admin1: z.string().trim().max(120).nullish(),
  country: z.string().trim().max(96).nullish(),
  latitude: z.number().min(-90).max(90),
  longitude: z.number().min(-180).max(180),
});
const results = z.object({ results: z.array(z.unknown()).max(10).optional() });
const unavailable = () =>
  Response.json(err("City lookup unavailable. Check your connection and retry."), { status: 502 });

// Keep the query out of the browser URL and access logs. Unlike a queued
// server action, typing again cancels this lookup without delaying the next one.
export async function POST(req: Request) {
  const input = await readLookup(req, search, 2048, "Enter 2 to 200 characters.");
  if (input instanceof Response) return input;
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", input.query);
  url.searchParams.set("count", "6");
  url.searchParams.set("format", "json");
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([req.signal, AbortSignal.timeout(6000)]),
      cache: "no-store",
      redirect: "error",
    });
    if (!response.ok) return unavailable();
    const parsed = results.safeParse(await response.json());
    if (!parsed.success) return unavailable();
    const matches: CityMatch[] = [];
    for (const row of parsed.data.results ?? []) {
      const match = place.safeParse(row);
      if (!match.success) continue;
      const { name, admin1, country, latitude: lat, longitude: lon } = match.data;
      const label = [...new Set([name, admin1, country].filter(Boolean))].join(", ");
      if (label.length > 300 || matches.some((m) => m.lat === lat && m.lon === lon && m.name === label))
        continue;
      matches.push({ name: label, lat, lon });
    }
    if (parsed.data.results?.length && !matches.length) return unavailable();
    return Response.json(ok(matches), {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return unavailable();
  }
}
