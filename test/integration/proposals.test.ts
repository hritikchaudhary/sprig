import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { user } from "@/db/auth-schema";
import { settings, plants, schedules, providerCredentials, notes } from "@/db/schema";
import { unscopedDb as db } from "@/lib/db";
import { commitProposal, optimizeAllPlants } from "@/lib/optimization";
import { optimizePlantSchedule } from "@/lib/actions/optimize";
import { optimizeSchedule } from "@/lib/ai/callSites";

const owner = crypto.randomUUID(),
  other = crypto.randomUUID(),
  plant = crypto.randomUUID();
const session = vi.hoisted(() => vi.fn());
vi.mock("@/lib/tenant", () => ({ requireUserId: session }));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/ai/callSites", () => ({
  optimizeSchedule: vi.fn(async () => ({
    rationale: "Example",
    adjustments: [
      { task_type: "water", new_interval_days: 9, reason: "Example A" },
      { task_type: "mist", new_interval_days: 2, reason: "Example B" },
    ],
  })),
}));

describe.runIf(process.env.TEST_DATABASE_URL)("review schedule changes", () => {
  beforeAll(async () => {
    await db
      .insert(user)
      .values([owner, other].map((id) => ({ id, name: "Gardener", email: id + "@example.test" })));
    await db.insert(plants).values({ id: plant, userId: owner, nickname: "Palm" });
    await db
      .insert(settings)
      .values({ id: owner, userId: owner, aiEnabled: true, autoOptimizeEnabled: true });
    await db
      .insert(providerCredentials)
      .values({ userId: owner, label: "Fixture", provider: "ollama-local", enabled: true });
    await db
      .insert(schedules)
      .values({ plantId: plant, userId: owner, taskType: "water", intervalDays: 7, nextDueAt: 500 });
    session.mockResolvedValue(owner);
  });
  afterAll(async () => {
    await db.delete(user).where(inArray(user.id, [owner, other]));
  });
  const read = () => db.select().from(schedules).where(eq(schedules.plantId, plant));
  it("preview does not write to existing or missing schedules", async () => {
    const before = await read();
    const result = await optimizePlantSchedule(plant);
    expect(result.ok).toBe(true);
    expect(await read()).toEqual(before);
    expect(optimizeSchedule).toHaveBeenCalledWith(expect.objectContaining({ owner }));
  });

  async function preview() {
    const result = await optimizePlantSchedule(plant);
    if (!result.ok) throw Error(result.error);
    return result.data;
  }
  it("accepts only the selected rows, rejects replay and restores dates exactly", async () => {
    const proposal = await preview();
    const apply = (id: string, ticket: string) => commitProposal(id, plant, ticket, ["water"]);
    expect((await apply(other, proposal.ticket)).ok).toBe(false);
    expect((await apply(owner, proposal.ticket + "x")).ok).toBe(false);
    const applied = await apply(owner, proposal.ticket);
    if (!applied.ok || !applied.data.undo) throw Error("No reversal");
    expect(await read()).toMatchObject([{ intervalDays: 9 }]);
    expect((await apply(owner, proposal.ticket)).ok).toBe(false);
    expect((await apply(owner, applied.data.undo)).ok).toBe(true);
    expect(await read()).toMatchObject([{ intervalDays: 7, nextDueAt: 500 }]);
    const all = await commitProposal(owner, plant, (await preview()).ticket, ["water", "mist"]);
    if (!all.ok || !all.data.undo) throw Error("No reversal");
    expect(await read()).toHaveLength(2);
    expect((await commitProposal(owner, plant, all.data.undo, ["water", "mist"])).ok).toBe(true);
    expect(await read()).toMatchObject([{ intervalDays: 7, nextDueAt: 500 }]);
  });
  it("a later edit invalidates the whole selection", async () => {
    const proposal = await preview();
    await db.update(schedules).set({ intervalDays: 6 }).where(eq(schedules.plantId, plant));
    expect((await commitProposal(owner, plant, proposal.ticket, ["water", "mist"])).ok).toBe(false);
    expect(await read()).toMatchObject([{ intervalDays: 6 }]);
  });
  it("runs scheduled work with its owner and no interactive session", async () => {
    session.mockClear().mockRejectedValue(Error("No session"));
    expect(await optimizeAllPlants(owner)).toEqual({ total: 1, changed: 1, errors: 0 });
    expect(session).not.toHaveBeenCalled();
    expect((await db.select().from(notes).where(eq(notes.plantId, plant)))[0].body).toContain("6 → 9");
    await db.update(settings).set({ aiEnabled: false }).where(eq(settings.userId, owner));
    vi.mocked(optimizeSchedule).mockClear();
    expect((await optimizeAllPlants(owner)).changed).toBe(0);
    expect(optimizeSchedule).not.toHaveBeenCalled();
  });
});
