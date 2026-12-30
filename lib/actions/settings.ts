"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { validLocation } from "@/lib/location";
import { ok, err } from "@/lib/result";
import { eq } from "drizzle-orm";
import { unscopedDb } from "@/lib/db";
import { requireUserId } from "@/lib/tenant";
import { getOrCreateUserSettings } from "@/lib/queries";
import { settings } from "@/db/schema";
import { user } from "@/db/auth-schema";

export async function getSettings() {
  const userId = await requireUserId();
  const [row] = await unscopedDb.select().from(settings).where(eq(settings.userId, userId)).limit(1);
  return row ?? null;
}

export async function ensureSettings() {
  const userId = await requireUserId();
  return getOrCreateUserSettings(userId);
}

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
const fields = z
  .strictObject({
    homeCity: z.string().trim().min(1).max(300).nullable(),
    homeLat: z.number().min(-90).max(90).nullable(),
    homeLon: z.number().min(-180).max(180).nullable(),
    experienceLevel: z.enum(["beginner", "intermediate", "advanced"]),
    units: z.enum(["ml", "oz"]),
    weekStart: z.union([z.literal(0), z.literal(1)]),
    language: z.string().min(2).max(32),
    themeMode: z.enum(["system", "light", "dark"]),
    quietHoursStart: time,
    quietHoursEnd: time,
    digestAt: time,
    autoOptimizeAt: time,
    autoOptimizeDay: z.int().min(0).max(6),
    digestEnabled: z.boolean(),
    weeklyDigestEnabled: z.boolean(),
    autoOptimizeEnabled: z.boolean(),
    notifyWater: z.boolean(),
    notifyFertilize: z.boolean(),
    notifyRepot: z.boolean(),
    notifyPrune: z.boolean(),
    notifyMist: z.boolean(),
    notifyRotate: z.boolean(),
    notifyDust: z.boolean(),
    notifyPhoto: z.boolean(),
    notifyCustom: z.boolean(),
    aiEnabled: z.boolean(),
    petSafety: z.boolean(),
  })
  .partial();
type SettingsPatch = z.input<typeof fields>;

export async function updateSettings(patch: SettingsPatch) {
  const userId = await requireUserId();
  const parsed = fields.safeParse(patch);
  if (!parsed.success) return err("Check the settings and try again.");
  if (!validLocation(parsed.data)) return err("Find a city again or clear your location.");
  await getOrCreateUserSettings(userId);
  await unscopedDb
    .update(settings)
    .set({ ...parsed.data, updatedAt: Date.now() })
    .where(eq(settings.userId, userId));
  revalidatePath("/", "layout");
  return ok(null);
}

export async function saveDisplayName(value: string) {
  const userId = await requireUserId();
  const name = z.string().trim().min(1).max(100).safeParse(value);
  if (!name.success) return err("Enter a name between 1 and 100 characters.");
  const [updated] = await unscopedDb
    .update(user)
    .set({ name: name.data, updatedAt: new Date() })
    .where(eq(user.id, userId))
    .returning({ name: user.name });
  if (!updated) return err("Your profile is unavailable. Sign in again and retry.");
  revalidatePath("/", "layout");
  return ok(updated.name);
}

export async function markOnboarded() {
  const userId = await requireUserId();
  await getOrCreateUserSettings(userId);
  await unscopedDb
    .update(settings)
    .set({ onboardedAt: Date.now(), updatedAt: Date.now() })
    .where(eq(settings.userId, userId));
  revalidatePath("/", "layout");
}
