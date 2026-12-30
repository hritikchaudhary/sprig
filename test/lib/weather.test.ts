import { afterEach, expect, it, vi } from "vitest";
import { getOutdoorForecast, getWeatherSummary } from "@/lib/weather";

afterEach(() => vi.unstubAllGlobals());

it("ignores missing readings instead of predicting frost or drought from nulls", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({
      hourly: { temperature_2m: [27, null, 25], relative_humidity_2m: [null, 80], cloudcover: [60, null] },
      daily: { temperature_2m_min: [null, 8, 10], precipitation_sum: [null, 3, 4] },
    }),
  );
  const place = { lat: 1, lon: 2 };
  expect(await getOutdoorForecast(place)).toEqual({
    minTempC: 8,
    frostSoon: false,
    rainMm: 7,
    rainSoon: true,
  });
  expect(await getWeatherSummary(place)).toEqual({
    meanTempC: 26,
    meanHumidity: 80,
    meanCloud: 60,
    pastDaysRainMm: 7,
  });
});
it("doesn't adjust care for empty or malformed readings", async () => {
  vi.stubGlobal("fetch", async () =>
    Response.json({ daily: { temperature_2m_min: [null, "unknown"] }, hourly: { relative_humidity_2m: [] } }),
  );
  const place = { lat: 3, lon: 4 };
  expect(await getOutdoorForecast(place)).toBeNull();
  expect(await getWeatherSummary(place)).toBeNull();
});
