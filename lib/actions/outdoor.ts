"use server";
import { and, eq, isNull } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { getOrCreateUserSettings } from "@/lib/queries";
import { plants } from "@/db/schema";
import { getOutdoorForecast } from "@/lib/weather";

export type OutdoorAlert = { kind: "frost" | "rain"; message: string };

/**
 * Frost / rain alerts for outdoor plants. Returns [] unless the user has at
 * least one outdoor plant, a home location, and the forecast warrants a warning.
 */
export async function getOutdoorAlerts(): Promise<OutdoorAlert[]> {
  const userId = await requireUserId();
  const settings = await getOrCreateUserSettings(userId);
  if (settings.homeLat == null || settings.homeLon == null) return [];

  const [outdoor] = await unscopedDb
    .select({ id: plants.id })
    .from(plants)
    .where(
      and(
        eq(plants.userId, userId),
        eq(plants.placement, "outdoor"),
        isNull(plants.archivedAt),
      ),
    )
    .limit(1);
  if (!outdoor) return [];

  const fc = await getOutdoorForecast({
    lat: settings.homeLat,
    lon: settings.homeLon,
  });
  if (!fc) return [];

  const alerts: OutdoorAlert[] = [];
  if (fc.frostSoon) {
    alerts.push({
      kind: "frost",
      message: `Frost risk in the next five days (low ${Math.round(fc.minTempC)}°C) — bring tender outdoor plants in or cover them.`,
    });
  }
  if (fc.rainSoon) {
    alerts.push({
      kind: "rain",
      message: `Rain forecast over five days (${Math.round(fc.rainMm)} mm) — outdoor plants may not need watering.`,
    });
  }
  return alerts;
}
