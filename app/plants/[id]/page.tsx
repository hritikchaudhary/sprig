import Link from "next/link";
import { captureError } from "@/lib/logger";
import { PlantAssignments } from "@/components/plant/PlantAssignments";
import { organization } from "@/lib/organization";
import { EditPlantLink } from "@/components/plant/EditPlantLink";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/AppShell";
import { format, isToday } from "date-fns";
import { Glyph } from "@/components/ui/Glyph";
import { PlantBack } from "@/components/plant/PlantBack";
import { PlantPortrait } from "@/components/plant/PlantPortrait";
import {
  getPlant,
  nowMs,
  getPlantPhotos,
  getPlantSchedules,
  getPlantTimeline,
  getCustomTasks,
  getPlantChildren,
  refreshHealthScore,
} from "@/lib/queries";
import { PlantTabs, TabsContent } from "@/components/ui/Tabs";
import { PlantOverview } from "@/components/plant/PlantOverview";
import { PlantTimeline } from "@/components/plant/PlantTimeline";
import { PlantCare } from "@/components/plant/PlantCare";
import { ChatFab } from "@/components/plant/ChatFab";
import { PlantPhotos } from "@/components/plant/PlantPhotos";
import { PlantInfo } from "@/components/plant/PlantInfo";
import { aiAvailability } from "@/lib/ai/availability";
import { requireUserId } from "@/lib/tenant";
import { getSettings } from "@/lib/actions/settings";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const row = await getPlant((await params).id);
  return { title: row ? "Plant details" : "Page not found" };
}

export default async function PlantDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const row = await getPlant(id);
  if (!row) notFound();

  const { plant, species, room } = row;
  const owner = await requireUserId();
  const [
    photos,
    schedules,
    timeline,
    customTasks,
    propagationChildren,
    settingsRow,
    assignments,
    availability,
  ] = await Promise.all([
    getPlantPhotos(plant.id),
    getPlantSchedules(plant.id),
    getPlantTimeline(plant.id),
    getCustomTasks(plant.id),
    getPlantChildren(plant.id),
    getSettings(),
    organization(owner, plant.id),
    aiAvailability(owner),
  ]);
  const aiEnabled = availability === "ready";
  const petSafety = settingsRow?.petSafety ?? true;

  // Best-effort refresh (non-blocking).
  void refreshHealthScore(plant.id).catch((error) => captureError(error, { scope: "plants.estimate" }));

  const today = format(nowMs(), "yyyy-MM-dd");
  const botanical = species?.canonicalName || species?.commonName || "Species unknown";
  const since = plant.acquisitionDate ?? plant.createdAt;
  const cover = photos.find((photo) => photo.id === plant.heroPhotoId);
  return (
    <AppShell activeTab="garden">
      <div className="crumb between">
        <PlantBack />
        <div className="row">
          {aiEnabled && plant.archivedAt == null && <ChatFab plant={plant} species={species} />}
          <EditPlantLink id={plant.id} />
        </div>
      </div>
      {plant.archivedAt != null && (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-(--radius-lg) bg-(--color-surface-2) px-4 py-2">
          <p>
            <strong>Archived</strong> · Care is paused.
          </p>
          <Link
            className="py-3 font-medium text-(--color-leaf-700) underline"
            href={`/plants/${plant.id}/edit`}
          >
            Restore or delete
          </Link>
        </div>
      )}
      <div className="plantpage">
        <PlantPortrait
          plant={{
            id: plant.id,
            nickname: plant.nickname,
            emoji: plant.emoji,
            heroPhotoId: plant.heroPhotoId,
          }}
          blurhash={cover?.blurhash}
        />
        <div className="record">
          <h1>{plant.nickname}</h1>
          <p className="latin">{botanical}</p>
          <div className="row location">
            <Glyph name="home" size={17} />
            <span className="wrap-anywhere">{room?.name ?? "Unassigned"}</span>
            <span aria-hidden>·</span>
            <time dateTime={format(since, "yyyy-MM-dd")} title={format(since, "PPP")}>
              Added {format(since, "MMM d")}
            </time>
          </div>
          <PlantTabs>
            <TabsContent value="overview">
              <PlantOverview
                plant={plant}
                species={species}
                schedules={schedules}
                customTasks={customTasks}
                journal={
                  <PlantTimeline
                    preview
                    timeline={{
                      notes: timeline.notes.slice(0, 1),
                      careLog: timeline.careLog.filter((log) => isToday(log.occurredAt)),
                    }}
                    photos={[]}
                    plant={plant}
                    schedules={schedules}
                    today={today}
                  />
                }
                propagationChildren={propagationChildren}
                aiEnabled={aiEnabled}
                petSafety={petSafety}
              />
            </TabsContent>
            <TabsContent value="timeline">
              <PlantTimeline
                today={today}
                timeline={timeline}
                photos={photos}
                plant={plant}
                schedules={schedules}
              />
            </TabsContent>
            <TabsContent value="care">
              <PlantCare today={today} plant={plant} schedules={schedules} aiEnabled={aiEnabled} />
            </TabsContent>
            <TabsContent value="photos">
              <PlantPhotos plant={plant} photos={photos} />
            </TabsContent>
            <TabsContent value="info">
              <PlantInfo
                roomName={room?.name ?? "Unassigned"}
                noteCount={timeline.noteCount}
                scheduleCount={plant.archivedAt == null ? schedules.filter((s) => s.enabled).length : 0}
                plant={plant}
                species={species}
                petSafety={petSafety}
              />
              <PlantAssignments
                plantId={plant.id}
                tags={assignments.tags}
                collections={assignments.collections}
              />
            </TabsContent>
          </PlantTabs>
        </div>
      </div>
    </AppShell>
  );
}
