import "server-only";
import { captureError } from "@/lib/logger";

// Providers may pad missing readings with null. A missing minimum is not 0 °C.
function readings(values: unknown): number[] {
  return Array.isArray(values) ? values.filter(Number.isFinite) : [];
}

type WeatherSummary = {
  meanTempC: number;
  meanHumidity: number;
  meanCloud: number;
  pastDaysRainMm: number;
};

const CACHE = new Map<string, { fetchedAt: number; summary: WeatherSummary }>();
const TTL_MS = 6 * 60 * 60 * 1000;

export async function getWeatherSummary(opts: {
  lat: number;
  lon: number;
}): Promise<WeatherSummary | null> {
  const key = `${opts.lat.toFixed(2)},${opts.lon.toFixed(2)}`;
  const cached = CACHE.get(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached.summary;

  try {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(opts.lat));
    url.searchParams.set("longitude", String(opts.lon));
    url.searchParams.set("hourly", "temperature_2m,relative_humidity_2m,cloudcover");
    url.searchParams.set("past_days", "7");
    url.searchParams.set("forecast_days", "1");
    url.searchParams.set("daily", "precipitation_sum");
    url.searchParams.set("timezone", "auto");
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      hourly?: {
        temperature_2m?: number[];
        relative_humidity_2m?: number[];
        cloudcover?: number[];
      };
      daily?: { precipitation_sum?: number[] };
    };
    const t = readings(json.hourly?.temperature_2m);
    const h = readings(json.hourly?.relative_humidity_2m);
    const c = readings(json.hourly?.cloudcover);
    const rain = readings(json.daily?.precipitation_sum);
    if (!h.length || !t.length || !c.length) return null;
    const mean = (arr: number[]) =>
      arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
    const summary: WeatherSummary = {
      meanTempC: mean(t),
      meanHumidity: mean(h),
      meanCloud: mean(c),
      pastDaysRainMm: rain.reduce((a, b) => a + b, 0),
    };
    CACHE.set(key, { fetchedAt: Date.now(), summary });
    return summary;
  } catch (err) {
    captureError(err, { scope: "weather" });
    return null;
  }
}

export function humidityFactor(summary: WeatherSummary): number {
  if (summary.meanHumidity >= 80) return 1.25;
  if (summary.meanHumidity >= 70) return 1.1;
  if (summary.meanHumidity <= 30) return 0.85;
  return 1.0;
}

export type OutdoorForecast = {
  /** Lowest forecast daily minimum over the window (°C). */
  minTempC: number;
  frostSoon: boolean;
  /** Total forecast precipitation over the window (mm). */
  rainMm: number;
  rainSoon: boolean;
};

const FC_CACHE = new Map<string, { fetchedAt: number; fc: OutdoorForecast }>();

/** Forecast minimum temperature + precipitation over the next ~5 days, for
 *  outdoor frost/rain alerts. */
export async function getOutdoorForecast(opts: {
  lat: number;
  lon: number;
}): Promise<OutdoorForecast | null> {
  const key = `${opts.lat.toFixed(2)},${opts.lon.toFixed(2)}`;
  const cached = FC_CACHE.get(key);
  if (cached && Date.now() - cached.fetchedAt < TTL_MS) return cached.fc;

  try {
    const url = new URL("https://api.open-meteo.com/v1/forecast");
    url.searchParams.set("latitude", String(opts.lat));
    url.searchParams.set("longitude", String(opts.lon));
    url.searchParams.set("daily", "temperature_2m_min,precipitation_sum");
    url.searchParams.set("forecast_days", "5");
    url.searchParams.set("timezone", "auto");
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) return null;
    const json = (await res.json()) as {
      daily?: { temperature_2m_min?: number[]; precipitation_sum?: number[] };
    };
    const mins = readings(json.daily?.temperature_2m_min);
    const rain = readings(json.daily?.precipitation_sum);
    if (!mins.length) return null;
    const minTempC = Math.min(...mins);
    const rainMm = rain.reduce((a, b) => a + b, 0);
    const fc: OutdoorForecast = {
      minTempC,
      frostSoon: minTempC <= 2,
      rainMm,
      rainSoon: rainMm >= 5,
    };
    FC_CACHE.set(key, { fetchedAt: Date.now(), fc });
    return fc;
  } catch (err) {
    captureError(err, { scope: "weather.forecast" });
    return null;
  }
}
