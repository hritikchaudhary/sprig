"use client";
import { useTransition, useState, useRef, useEffect } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { usePlantDraft } from "./usePlantDraft";
import { unstable_rethrow, useRouter, useSearchParams } from "next/navigation";
import { archivePlant, deletePlant, restorePlant, savePlantEdit } from "@/lib/actions/plants";
import { suggestPlantNicknames } from "@/lib/actions/identify";
import { Dialog } from "@/components/ui/Dialog";
import { originForPlant, previousIsPlant } from "./PlantBack";
import { PlantPhoto } from "./PlantPhoto";
import { PhotoPicker, useRevokePreview, type Preview } from "./PhotoPicker";
import { clientRequestId } from "@/lib/client-request-id";
import { Button } from "@/components/ui/Button";
import { Input, Label, Textarea } from "@/components/ui/Field";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { useToast } from "@/components/ui/Toaster";
import type { Plant, Species } from "@/db/schema";
import { gardenDay } from "@/lib/garden-time";
import { useGardenZone } from "@/components/GardenTime";
import { PlantRoom, PlantSource } from "./PlantFields";
import type { PlantPatch } from "@/lib/plant-write";
import { Sparkles, Trash, Camera, ChevronDown, Sprout, NotebookPen, Archive } from "lucide-react";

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
  const params = useSearchParams();
  const tab = params.get("tab");
  const details = params.get("section") === "details";
  const managing = params.get("section") === "manage";
  const back =
    `/plants/${plant.id}` +
    (tab && ["timeline", "info", "photos", "care"].includes(tab) ? "?tab=" + tab : "");
  const zone = useGardenZone();
  const [initial] = useState(() => ({
    nickname: plant.nickname,
    emoji: plant.emoji ?? "🪴",
    roomId: plant.roomId,
    canonicalName: species?.canonicalName ?? "",
    placement: plant.placement ?? "indoor",
    potType: plant.potType ?? "",
    potDiameterCm: plant.potDiameterCm?.toString() ?? "",
    soilMix: plant.soilMix ?? "",
    lightCondition: plant.lightCondition ?? "",
    acquisitionDay: plant.acquisitionDate == null ? "" : gardenDay(plant.acquisitionDate, zone),
    acquisitionSource: plant.acquisitionSource,
    notes: plant.notes ?? "",
  }));
  type Key = keyof typeof initial;
  const [draft, setDraft] = useState(initial);
  const { nickname, canonicalName, placement } = draft;
  const [busy, setBusy] = useState<"save" | "archive" | "restore" | "delete">();
  const [error, setError] = useState("");
  const [invalid, setInvalid] = useState<Key>();
  const [submitting, startTransition] = useTransition();
  const [archived, setArchived] = useState(plant.archivedAt != null);
  const [returning, setReturning] = useState(false);
  const refreshOnClose = useRef(false);
  const pending = !!busy || submitting || returning;
  const [picking, setPicking] = useState(false);
  const [decoding, setDecoding] = useState(false);
  const [photoError, setPhotoError] = useState("");
  const [cover, setCover] = useState<(Preview & { requestId: string }) | null>(null);
  useRevokePreview(cover);
  const photoButton = useRef<HTMLButtonElement>(null);
  const conditions = useRef<HTMLElement>(null);
  const nameRequest = useRef<symbol | null>(null);
  const [suggesting, setSuggesting] = useState(false);
  const [nicknameOptions, setNicknameOptions] = useState<{ name: string; rationale: string }[]>([]);
  // A response can be lost after the server commits. Include previously
  // attempted fields in a retry even if the user reverted one of them.
  const [attempted, setAttempted] = useState<Key[]>([]);
  const changes = (Object.keys(initial) as Key[]).filter((key) => draft[key] !== initial[key]);
  const dirty = !!cover || !!changes.length || !!attempted.length;
  const allowNavigation = usePlantDraft(dirty || decoding, pending);

  useEffect(() => {
    if (details) conditions.current?.scrollIntoView({ block: "start", behavior: "instant" });
  }, [details]);

  // Ignore a late suggestion if its input changed or the editor closed.
  useEffect(
    () => () => {
      nameRequest.current = null;
    },
    [nickname, canonicalName],
  );

  function change<K extends Key>(key: K, value: (typeof draft)[K]) {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (invalid === key) setInvalid(undefined);
    setError("");
    if (key === "nickname" || key === "canonicalName") {
      setNicknameOptions([]);
    }
  }

  function input(key: Exclude<Key, "placement" | "acquisitionSource" | "roomId">) {
    return {
      name: key,
      value: draft[key],
      autoComplete: "off",
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
        change(key, event.target.value),
      "aria-invalid": invalid === key || undefined,
      "aria-describedby": invalid === key ? "invalid-" + key : undefined,
    };
  }

  function fieldError(key: Key, message: string) {
    return (
      invalid === key && (
        <p className="danger text-sm" role="alert" id={"invalid-" + key}>
          {message}
        </p>
      )
    );
  }

  function returnsToPlant() {
    return dialog || previousIsPlant(back);
  }

  function finish() {
    allowNavigation();
    setReturning(true);
    if (returnsToPlant()) router.back();
    else router.replace(back);
  }

  async function close(trigger?: HTMLElement) {
    if (pending) return;
    if (
      (dirty || decoding) &&
      !(await confirm({
        trigger,
        title: "Discard unsaved plant edits?",
        description: "Changes to this plant and any selected photo will be lost.",
        cancelLabel: "Keep editing",
        confirmLabel: "Discard edits",
        danger: true,
      }))
    )
      return;
    finish();
  }

  async function run(action: NonNullable<typeof busy>, trigger?: HTMLButtonElement) {
    if (pending || decoding) return;
    if (
      action === "archive" &&
      !(await confirm({
        trigger,
        title: `Archive ${plant.nickname}?`,
        description:
          "Care reminders will pause. Photos and history stay with the plant. You can restore it at any time.",
        confirmLabel: "Archive plant",
      }))
    )
      return;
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
    nameRequest.current = null;
    try {
      if (action === "delete") {
        const result = await deletePlant(plant.id, dialog);
        if (!result.ok) return setError(result.error);
        if (result.data.warning) toast.error(result.data.warning);
        else toast.success("Plant deleted");
        allowNavigation();
        setReturning(true);
        refreshOnClose.current = true;
        const origin = returnsToPlant() && originForPlant(`/plants/${plant.id}`);
        if (origin) history.go(origin.delta);
        else router.replace("/plants");
      } else if (action === "save") {
        if (!dirty) return finish();
        const keys = new Set([...changes, ...attempted]);
        const patch: PlantPatch & { acquisitionDay?: string | null } = Object.fromEntries(
          [...keys].map((key) => {
            const value = key === "notes" ? draft.notes : draft[key]?.trim();
            return [key, !value ? null : key === "potDiameterCm" ? Number(value) : value];
          }),
        );
        const result = await savePlantEdit(
          plant.id,
          patch,
          cover ? { file: cover.file, requestId: cover.requestId } : undefined,
          returnsToPlant() ? undefined : tab,
        );
        if (!result.ok) return setError(result.error);
        refreshOnClose.current = true;
        toast.success("Changes saved");
        finish();
      } else {
        const result = await (action === "archive"
          ? archivePlant(plant.id, dialog)
          : restorePlant(plant.id, dialog));
        if (!result.ok) return setError(result.error);
        toast.success(action === "archive" ? "Plant archived" : "Plant restored");
        setArchived(action === "archive");
        refreshOnClose.current = true;
        if (managing) finish();
      }
    } catch (error) {
      unstable_rethrow(error);
      if (action === "save") setAttempted([...new Set([...attempted, ...changes])]);
      setError("Could not confirm the change. Check the connection and retry.");
    } finally {
      setBusy(undefined);
    }
  }

  async function fetchNicknameSuggestions() {
    const request = Symbol();
    nameRequest.current = request;
    try {
      setSuggesting(true);
      const res = await suggestPlantNicknames({
        canonicalName,
        commonName: canonicalName === species?.canonicalName ? species.commonName : null,
        // Avoid the current name AND anything already suggested, so re-rolling
        // yields fresh ideas rather than the same handful.
        avoid: [nickname.trim(), ...nicknameOptions.map((o) => o.name)].filter(Boolean),
      });
      if (request !== nameRequest.current) return;
      if (!res.ok) {
        toast.error(res.error ?? "Couldn't suggest names");
        return;
      }
      setNicknameOptions(res.data ?? []);
    } catch {
      if (request === nameRequest.current)
        setError("Suggestions unavailable. Enter a nickname or try again.");
    } finally {
      setSuggesting(false);
    }
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated || pending || decoding) return;
    const form = event.currentTarget;
    const problem = nickname.trim()
      ? form.querySelector<HTMLInputElement>("input:invalid")
      : form.querySelector<HTMLInputElement>("#nickname");
    if (problem) {
      setInvalid(problem.name as Key);
      const section = problem.closest("details");
      if (section) section.open = true;
      problem.focus({ preventScroll: true });
      problem.scrollIntoView({ block: "center", behavior: "instant" });
      return;
    }
    startTransition(() => run("save"));
  }

  const actions = (
    <div className="space-y-3">
      <p className="meta">
        {archived
          ? "Care is paused. Restore this plant to resume reminders."
          : "Archiving pauses care and keeps your photos and history."}
        {dirty && " These actions are separate from your unsaved edits."}
      </p>
      <div className="row flex-wrap">
        {archived ? (
          <Button
            type="button"
            variant={managing ? "primary" : "secondary"}
            loading={busy === "restore"}
            onClick={() => startTransition(() => run("restore"))}
          >
            Restore
          </Button>
        ) : (
          <Button
            type="button"
            variant="secondary"
            loading={busy === "archive"}
            onClick={(event) => run("archive", event.currentTarget)}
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
    </div>
  );
  const content = managing ? (
    actions
  ) : (
    <>
      <div className="uploadblock">
        {cover ? (
          <div className="photo">
            {/* eslint-disable-next-line @next/next/no-img-element -- local preview revoked on replacement */}
            <img className="h-full w-full object-cover" src={cover.url} alt="New cover preview" />
          </div>
        ) : (
          <PlantPhoto plant={{ ...plant, emoji: draft.emoji }} />
        )}
        <div className="min flex-1">
          <button
            ref={photoButton}
            type="button"
            className="link min-h-11"
            aria-expanded={picking}
            onClick={() => {
              setPicking(!picking);
              setPhotoError("");
            }}
          >
            <Camera size={18} aria-hidden />
            {cover || plant.heroPhotoId ? "Change photo" : "Add photo"}
          </button>
          {cover ? (
            <button
              type="button"
              className="link min-h-11"
              onClick={() => {
                setCover(null);
                setError("");
                setPhotoError("");
                setPicking(false);
                photoButton.current?.focus();
              }}
            >
              Remove selection
            </button>
          ) : (
            <span className="meta block">Camera or library</span>
          )}
        </div>
        <label className="grid shrink-0 gap-1 text-sm font-bold text-center">
          <span>Emoji</span>
          <Input
            className="w-14 text-center px-1 py-2 min-h-11"
            {...input("emoji")}
            aria-label="Plant emoji"
            maxLength={32}
            onFocus={(event) => event.currentTarget.select()}
          />
        </label>
      </div>
      {picking && (
        <PhotoPicker
          onError={setPhotoError}
          onDecodingChange={setDecoding}
          disabled={pending || decoding}
          onChoose={(photo) => {
            setCover({ ...photo, requestId: clientRequestId() });
            setError("");
            setPhotoError("");
            setPicking(false);
            photoButton.current?.focus();
          }}
        />
      )}
      {decoding ? (
        <p role="status" className="meta">
          Opening photo…
        </p>
      ) : (
        photoError && (
          <p className="danger text-sm" role="alert">
            {photoError}
          </p>
        )
      )}
      {cover && (
        <p className="meta">Saving adds this cover to Photos. Existing pictures stay in your album.</p>
      )}
      <div className="field">
        <label htmlFor="nickname">Plant name</label>
        <div className="name-field">
          <input id="nickname" required maxLength={300} {...input("nickname")} />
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
        {fieldError("nickname", "Enter a plant name.")}
        {suggesting && (
          <span role="status" className="meta">
            Finding names…
          </span>
        )}
        {nicknameOptions.length > 0 && (
          <div className="row flex-wrap">
            {nicknameOptions.map((opt) => (
              <button
                key={opt.name}
                type="button"
                className="pill"
                aria-pressed={nickname === opt.name}
                title={opt.rationale}
                onClick={() => {
                  change("nickname", opt.name);
                  document.getElementById("nickname")?.focus();
                }}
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
          {...input("canonicalName")}
          aria-describedby={canonicalName !== initial.canonicalName ? "care-kept" : undefined}
        />
      </label>
      {canonicalName !== initial.canonicalName && (
        <p className="meta mt-1" id="care-kept">
          Changing species keeps all schedules and care history. Adjust schedules in Care.
          {aiEnabled &&
            canonicalName.trim() &&
            " A new species name may go to your provider for care guidance."}
        </p>
      )}
      <PlantRoom rooms={rooms} value={draft.roomId} onChange={(room) => change("roomId", room)} />
      <div className="edit-extras">
        <details open={!dialog || details || undefined}>
          <summary ref={conditions} id="conditions">
            <Sprout />
            Growing conditions
            <ChevronDown />
          </summary>
          <div className="space-y-3">
            <div>
              <p className="mb-1.5 text-sm font-bold">Placement</p>
              <div className="flex gap-2" role="group" aria-label="Placement">
                {(["indoor", "outdoor"] as const).map((p) => (
                  <Button
                    type="button"
                    key={p}
                    variant={placement === p ? "tinted" : "secondary"}
                    aria-pressed={placement === p}
                    onClick={() => change("placement", p)}
                    className="flex-1"
                  >
                    {p === "outdoor" ? "Outdoor" : "Indoor"}
                  </Button>
                ))}
              </div>
              {placement === "outdoor" && (
                <p className="mt-1 meta">
                  Frost and rain alerts use the city set in Profile when weather is available.
                </p>
              )}
            </div>
            <div>
              <Label htmlFor="light">Light</Label>
              <Input
                id="light"
                {...input("lightCondition")}
                maxLength={500}
                placeholder="Bright indirect, north window…"
              />
            </div>
            <div>
              <Label htmlFor="pot">Pot type</Label>
              <Input id="pot" {...input("potType")} maxLength={500} />
            </div>
            <div>
              <Label htmlFor="pot-size">Pot diameter (cm)</Label>
              <Input
                id="pot-size"
                type="number"
                inputMode="decimal"
                min="0.1"
                max="10000"
                step="any"
                {...input("potDiameterCm")}
              />
              {fieldError("potDiameterCm", "Enter 0.1 to 10,000 cm, or leave the diameter blank.")}
            </div>
            <div>
              <Label htmlFor="soil">Soil mix</Label>
              <Input id="soil" {...input("soilMix")} maxLength={500} />
            </div>
          </div>
        </details>
        <details open={!dialog || undefined}>
          <summary>
            <NotebookPen />
            Origin and notes
            <ChevronDown />
          </summary>
          <div className="space-y-3">
            <PlantSource
              value={draft.acquisitionSource}
              onChange={(value) => change("acquisitionSource", value)}
              onClear={() => change("acquisitionSource", null)}
            />
            <div>
              <Label htmlFor="since">In your garden since</Label>
              <Input id="since" type="date" max="9999-12-31" {...input("acquisitionDay")} />
              {fieldError("acquisitionDay", "Enter a valid date or leave it blank.")}
            </div>
            <div>
              <Label htmlFor="notes">Notes</Label>
              <Textarea id="notes" maxLength={50000} {...input("notes")} />
            </div>
          </div>
        </details>
        <details>
          <summary>
            <Archive />
            {archived ? "Restore or delete" : "Archive or delete"}
            <ChevronDown />
          </summary>
          {actions}
        </details>
      </div>
    </>
  );

  const fields = (
    <form
      className="plant-form plant-edit"
      noValidate
      onSubmit={submit}
      onKeyDown={(e) => {
        if (!managing && e.key === "Enter" && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) {
          e.preventDefault();
          e.currentTarget.requestSubmit();
        }
      }}
    >
      <div
        className="edit-scroll"
        onFocus={(event) => {
          if (event.target.matches("input:not([type=radio]), textarea, select"))
            event.target.scrollIntoView({ block: "nearest", behavior: "instant" });
        }}
      >
        <fieldset className="min-w-0" disabled={!hydrated || pending}>
          {content}
        </fieldset>
      </div>
      <div className="edit-footer">
        {error && (
          <p role="alert" className="danger text-sm mb-2">
            {error}
          </p>
        )}
        <div className="row">
          <Button
            type="button"
            disabled={!hydrated || pending}
            variant="secondary"
            className="flex-1"
            onClick={(event) => void close(event.currentTarget)}
          >
            Cancel
          </Button>
          {!managing && (
            <Button
              type="submit"
              className="flex-1"
              disabled={!hydrated || pending || decoding}
              loading={busy === "save" || (returning && !managing)}
            >
              Save changes
            </Button>
          )}
        </div>
      </div>
    </form>
  );
  if (!dialog) return fields;
  return (
    <Dialog
      open
      className="plant-edit-dialog"
      title={managing ? plant.nickname : "Edit plant"}
      focusSelector={managing ? "fieldset button" : details ? "#conditions" : "#nickname"}
      busy={pending}
      onOpenChange={(next) => {
        if (!next) void close();
      }}
      restoreFocus={() => {
        // The intercepted editor is gone now. Refreshing it before the
        // underlying plant returns can hard-navigate to the standalone form.
        if (refreshOnClose.current) router.refresh();
        const source = document.getElementById(
          managing && !refreshOnClose.current ? "edit-manage" : details ? "edit-details" : "edit-plant",
        );
        (source ?? document.getElementById("edit-plant"))?.focus({ preventScroll: true });
      }}
    >
      {fields}
    </Dialog>
  );
}
