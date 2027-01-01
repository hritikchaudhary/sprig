"use client";
import { useTransition, useState, useRef } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { usePlantDraft } from "./usePlantDraft";
import { unstable_rethrow, useRouter, useSearchParams } from "next/navigation";
import { archivePlant, deletePlant, restorePlant, savePlantEdit } from "@/lib/actions/plants";
import { suggestPlantNicknames } from "@/lib/actions/identify";
import { Dialog } from "@/components/ui/Dialog";
import { PlantPhoto } from "./PlantPhoto";
import { PhotoPicker, useRevokePreview, type Preview } from "./PhotoPicker";
import { clientRequestId } from "@/lib/client-request-id";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Field";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toaster";
import type { Plant, Species } from "@/db/schema";
import { cn } from "@/lib/utils";
import { Sparkles, Trash, Camera } from "lucide-react";

export function PlantEditor({
  plant,
  species,
  rooms,
  aiEnabled,
  dialog,
}: {
  dialog: boolean;
  aiEnabled: boolean;
  plant: Plant;
  species: Species | null;
  rooms: { id: string; name: string; emoji: string | null }[];
}) {
  const router = useRouter();
  const confirm = useConfirm();
  const hydrated = useHydrated();
  const toast = useToast();
  const tab = useSearchParams().get("tab");
  const back =
    `/plants/${plant.id}` +
    (tab && ["timeline", "info", "photos", "care"].includes(tab) ? "?tab=" + tab : "");
  const [busy, setBusy] = useState<"save" | "archive" | "restore" | "delete">();
  const [error, setError] = useState("");
  const [canonicalName, setSpecies] = useState(species?.canonicalName ?? "");
  const [potSize, setPotSize] = useState(plant.potDiameterCm?.toString() ?? "");
  const [submitting, startTransition] = useTransition();
  const pending = !!busy || submitting;
  const [picking, setPicking] = useState(false);
  const [cover, setCover] = useState<(Preview & { requestId: string }) | null>(null);
  useRevokePreview(cover);

  const nicknameInput = useRef<HTMLInputElement>(null);
  const generation = useRef(0);
  const [nickname, setNickname] = useState(plant.nickname);
  const [emoji, setEmoji] = useState(plant.emoji ?? "🪴");
  const [roomId, setRoomId] = useState(plant.roomId);
  const [potType, setPotType] = useState(plant.potType ?? "");
  const [soilMix, setSoilMix] = useState(plant.soilMix ?? "");
  const [lightCondition, setLightCondition] = useState(plant.lightCondition ?? "");
  const [placement, setPlacement] = useState<"indoor" | "outdoor">(
    (plant.placement as "indoor" | "outdoor" | null) ?? "indoor",
  );
  const [notes, setNotes] = useState(plant.notes ?? "");
  const [suggesting, setSuggesting] = useState(false);
  const [nicknameOptions, setNicknameOptions] = useState<{ name: string; rationale: string }[]>([]);

  const dirty =
    !!cover ||
    nickname !== plant.nickname ||
    emoji !== (plant.emoji ?? "🪴") ||
    roomId !== plant.roomId ||
    potType !== (plant.potType ?? "") ||
    potSize !== (plant.potDiameterCm?.toString() ?? "") ||
    lightCondition !== (plant.lightCondition ?? "") ||
    soilMix !== (plant.soilMix ?? "") ||
    notes !== (plant.notes ?? "") ||
    placement !== (plant.placement ?? "indoor") ||
    canonicalName !== (species?.canonicalName ?? "");
  const allowNavigation = usePlantDraft(dirty, pending);

  async function close(trigger?: HTMLElement) {
    if (pending) return;
    if (
      dirty &&
      !(await confirm({
        trigger,
        title: "Discard unsaved plant edits?",
        confirmLabel: "Discard edits",
        danger: true,
      }))
    )
      return;
    allowNavigation();
    if (dialog) router.back();
    else router.replace(back);
  }
  async function run(action: NonNullable<typeof busy>, trigger?: HTMLButtonElement) {
    if (pending) return;
    if (
      action === "delete" &&
      !(await confirm({
        trigger,
        title: `Delete ${plant.nickname}?`,
        description:
          "This permanently removes the plant, photos, notes, schedules and care history. Cuttings stay in your garden without the parent link.",
        danger: true,
        confirmLabel: "Delete forever",
      }))
    )
      return;
    setBusy(action);
    setError("");
    try {
      if (action === "delete") {
        const result = await deletePlant(plant.id);
        if (!result.ok) return setError(result.error);
        if (result.data.warning) toast.error(result.data.warning);
        allowNavigation();
        router.replace("/plants");
      } else if (action === "save") {
        const result = await savePlantEdit(
          plant.id,
          {
            nickname,
            emoji,
            roomId,
            canonicalName: canonicalName.trim() || null,
            potType: potType || null,
            potDiameterCm: potSize ? Number(potSize) : null,
            soilMix: soilMix || null,
            lightCondition: lightCondition || null,
            placement,
            notes: notes || null,
          },
          cover ? { file: cover.file, requestId: cover.requestId } : undefined,
          tab,
        );
        if (!result.ok) return setError(result.error);
      } else {
        const result = await (action === "archive" ? archivePlant(plant.id) : restorePlant(plant.id));
        if (!result.ok) return setError(result.error);
        toast.success(action === "archive" ? "Plant archived" : "Plant restored");
      }
    } catch (error) {
      unstable_rethrow(error);
      setError("Could not confirm the change. Check the connection and retry.");
    } finally {
      setBusy(undefined);
    }
  }

  async function fetchNicknameSuggestions() {
    const request = ++generation.current;
    try {
      setSuggesting(true);
      const res = await suggestPlantNicknames({
        canonicalName,
        commonName: canonicalName === species?.canonicalName ? species.commonName : null,
        // Avoid the current name AND anything already suggested, so re-rolling
        // yields fresh ideas rather than the same handful.
        avoid: [nickname.trim(), ...nicknameOptions.map((o) => o.name)].filter(Boolean),
      });
      if (request !== generation.current) return;
      if (!res.ok) {
        toast.error(res.error ?? "Couldn't suggest names");
        return;
      }
      setNicknameOptions(res.data ?? []);
    } catch {
      if (request === generation.current) setError("Suggestions unavailable. Enter a nickname or try again.");
    } finally {
      setSuggesting(false);
    }
  }

  const fields = (
    <form
      className="plant-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!hydrated || pending) return;
        // Validate before the transition disables the fieldset. Disabling
        // the invalid input immediately drops its focus in WebKit.
        if (!nickname.trim()) {
          setError("Enter a nickname.");
          nicknameInput.current?.focus();
          return;
        }
        startTransition(() => run("save"));
      }}
    >
      <fieldset className="min-w-0" disabled={!hydrated || pending}>
        <div className="uploadblock">
          {cover ? (
            <div className="photo">
              {/* eslint-disable-next-line @next/next/no-img-element -- temporary local file, revoked on replacement */}
              <img className="h-full w-full object-cover" src={cover.url} alt="New cover preview" />
            </div>
          ) : (
            <PlantPhoto plant={plant} />
          )}
          <div className="min">
            <button
              type="button"
              className="link pick"
              aria-expanded={picking}
              onClick={() => setPicking((value) => !value)}
            >
              <Camera size={18} aria-hidden />
              Change photo
            </button>
            {cover ? (
              <button type="button" className="link danger" onClick={() => setCover(null)}>
                Remove selection
              </button>
            ) : (
              <span className="meta">Optional · saved to your garden</span>
            )}
          </div>
        </div>
        {picking && (
          <PhotoPicker
            onError={setError}
            disabled={pending}
            onChoose={(photo) => {
              setCover({ ...photo, requestId: clientRequestId() });
              setError("");
              setPicking(false);
            }}
          />
        )}
        {cover && (
          <p className="meta">Saving adds this cover to Photos. Existing pictures stay in your album.</p>
        )}
        <div className="field">
          <label htmlFor="nickname">{dialog ? "Plant name" : "Nickname"}</label>
          <div className="name-field">
            <input
              id="nickname"
              ref={nicknameInput}
              required
              maxLength={300}
              value={nickname}
              aria-describedby={error ? "edit-error" : undefined}
              onChange={(event) => {
                generation.current++;
                setNickname(event.target.value);
                setNicknameOptions([]);
                setError("");
              }}
            />
            {aiEnabled && (
              <button
                type="button"
                className="icon"
                disabled={suggesting}
                aria-busy={suggesting}
                aria-label="Suggest nicknames"
                title="Suggest nicknames with AI"
                onClick={fetchNicknameSuggestions}
              >
                <Sparkles size={17} aria-hidden />
              </button>
            )}
          </div>
          {nicknameOptions.length > 0 && (
            <div className="row flex-wrap">
              {nicknameOptions.map((opt) => (
                <button
                  key={opt.name}
                  type="button"
                  className="pill"
                  aria-pressed={nickname === opt.name}
                  title={opt.rationale}
                  onClick={() => setNickname(opt.name)}
                >
                  {opt.name}
                </button>
              ))}
            </div>
          )}
        </div>
        <label className="field">
          Species
          <input
            maxLength={500}
            value={canonicalName}
            aria-describedby="care-kept"
            onChange={(event) => {
              generation.current++;
              setSpecies(event.target.value);
              setNicknameOptions([]);
            }}
          />
        </label>
        <p className="meta mt-1" id="care-kept" hidden={canonicalName === (species?.canonicalName ?? "")}>
          Changing species keeps all schedules and care history. Adjust schedules in Care.
          {aiEnabled && canonicalName && " A new species name may go to your provider for care guidance."}
        </p>
        {rooms.length > 0 && (
          <label className="field">
            Room
            <select value={roomId ?? ""} onChange={(event) => setRoomId(event.target.value || null)}>
              <option value="">Unassigned</option>
              {rooms.map((room) => (
                <option key={room.id} value={room.id}>
                  {room.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <div className="edit-extras">
          <details className="plant-options" open={!dialog || undefined}>
            <summary>More details</summary>
            <div className="space-y-3">
              <label className="field">
                Plant emoji
                <input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={32} />
              </label>
              <div>
                <Label htmlFor="pot">Pot type</Label>
                <Input id="pot" value={potType} onChange={(e) => setPotType(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="pot-size">Pot diameter (cm)</Label>
                <Input
                  id="pot-size"
                  type="number"
                  min="0.1"
                  max="10000"
                  step="any"
                  value={potSize}
                  onChange={(e) => setPotSize(e.target.value)}
                />
              </div>
              <div>
                <Label htmlFor="soil">Soil mix</Label>
                <Input id="soil" value={soilMix} onChange={(e) => setSoilMix(e.target.value)} />
              </div>
              <div>
                <Label htmlFor="light">Light</Label>
                <Input
                  id="light"
                  value={lightCondition}
                  onChange={(e) => setLightCondition(e.target.value)}
                  placeholder="bright indirect, north window…"
                />
              </div>
              <div>
                <p>Placement</p>
                <div className="flex gap-2" role="group" aria-label="Placement">
                  {(["indoor", "outdoor"] as const).map((p) => (
                    <button
                      type="button"
                      key={p}
                      aria-pressed={placement === p}
                      onClick={() => setPlacement(p)}
                      className={cn(
                        "flex-1 min-h-11 rounded-(--radius-pill) px-4 py-2 text-[13px] font-medium capitalize transition",
                        placement === p ? "bg-(--tint) text-(--pine)" : "bg-(--color-surface) hairline",
                      )}
                    >
                      {p === "outdoor" ? "Outdoor" : "Indoor"}
                    </button>
                  ))}
                </div>
                {placement === "outdoor" && (
                  <p className="mt-1 text-[12px] text-(--color-ink-muted)">
                    Frost and rain alerts use the city set in Profile when weather is available.
                  </p>
                )}
              </div>
              <div>
                <Label htmlFor="notes">Notes</Label>
                <Textarea id="notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
            </div>
          </details>
          <details className="plant-options" open={!dialog || undefined}>
            <summary>{plant.archivedAt ? "Restore or delete" : "Archive or delete"}</summary>
            <div className="row flex-wrap">
              {plant.archivedAt ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={busy === "restore"}
                  onClick={() => run("restore")}
                >
                  Restore
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  loading={busy === "archive"}
                  onClick={() => run("archive")}
                >
                  Archive
                </Button>
              )}
              <Button
                type="button"
                variant="danger"
                loading={busy === "delete"}
                onClick={(event) => run("delete", event.currentTarget)}
              >
                <Trash className="size-4" /> Delete
              </Button>
            </div>
          </details>
        </div>
        <p role="alert" className="danger mt-2 empty:hidden" id="edit-error">
          {error}
        </p>
        <div className="row foot">
          <Button
            type="button"
            variant="secondary"
            className="flex-1"
            onClick={(event) => void close(event.currentTarget)}
          >
            Cancel
          </Button>
          <Button type="submit" className="flex-1" loading={submitting || busy === "save"}>
            Save changes
          </Button>
        </div>
      </fieldset>
    </form>
  );
  if (!dialog) return fields;
  return (
    <Dialog
      open
      title="Edit plant"
      focusSelector="#nickname"
      busy={pending}
      onOpenChange={(next) => {
        if (!next) void close();
      }}
      restoreFocus={() => document.getElementById("edit-plant")?.focus({ preventScroll: true })}
    >
      {fields}
    </Dialog>
  );
}
