"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Camera, ArrowRight, Sparkles, Stethoscope } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { Card } from "@/components/ui/Card";
import { Chip } from "@/components/ui/Chip";
import {
  analyzePlantImage,
  createPlantFromAnalysis,
  createPlantManual,
  suggestPlantNicknames,
} from "@/lib/actions/identify";
import { promoteToGarden } from "@/lib/actions/wishlist";
import { quickScanHealth } from "@/lib/actions/quickadd";
import { PhotoPicker, useRevokePreview, type Preview } from "./PhotoPicker";
import { useHydrated } from "@/lib/use-hydrated";
import { clientRequestId } from "@/lib/client-request-id";
import { usePlantDraft } from "./usePlantDraft";
import { Dialog } from "@/components/ui/Dialog";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { Glyph } from "@/components/ui/Glyph";
import { intervalBounds } from "@/lib/intervals";
import { cn } from "@/lib/utils";

type Stage = "pick" | "analyzing" | "review" | "details" | "saving";

type Candidate = {
  canonical_name: string;
  common_name: string;
  confidence: number;
  rationale: string;
};

type Room = { id: string; name: string; emoji: string | null };

type Wish = {
  id: string;
  name: string;
  canonicalName: string;
  onDismiss: () => void;
  restoreFocus: () => void;
};
export function AddPlantFlow({
  rooms,
  aiReady,
  today,
  dialog,
  wish,
}: {
  rooms: Room[];
  aiReady: boolean;
  today: string;
  dialog: boolean;
  wish?: Wish;
}) {
  const hydrated = useHydrated();
  const router = useRouter();
  const requestId = useRef<string | null>(null);
  const saving = useRef(false);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const [stage, setStage] = useState<Stage>(dialog ? "details" : "pick");
  const [manual, setManual] = useState(dialog);
  const confirm = useConfirm();
  const [addWater, setAddWater] = useState<boolean | undefined>(dialog ? true : undefined);
  const [firstWater, setFirstWater] = useState(today);
  const [interval, setInterval] = useState("7");
  const [photo, setPhoto] = useState<(Preview & { requestId: string }) | null>(null);
  useRevokePreview(photo);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [notes, setNotes] = useState<string | null>(null);
  const [pickedCanonical, setPickedCanonical] = useState<string | null>(null);
  const [manualName, setManualName] = useState(wish?.canonicalName ?? "");
  const [nickname, setNickname] = useState(wish?.name ?? "");
  const [emoji, setEmoji] = useState("🪴");
  const [roomId, setRoomId] = useState<string | null>(null);
  const [source, setSource] = useState<"bought" | "gifted" | "propagated" | "found" | "other">("bought");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [suggesting, setSuggesting] = useState(false);
  const [nicknameOptions, setNicknameOptions] = useState<{ name: string; rationale: string }[]>([]);
  const [health, setHealth] = useState<{
    urgency: "low" | "medium" | "high";
    summary: string;
    healthScore: number;
  } | null>(null);
  const dirty = !!(
    nickname !== (wish?.name ?? "") ||
    manualName !== (wish?.canonicalName ?? "") ||
    pickedCanonical ||
    photo ||
    roomId ||
    source !== "bought" ||
    emoji !== "🪴" ||
    addWater !== (dialog ? true : undefined) ||
    firstWater !== today ||
    interval !== "7"
  );
  const allowNavigation = usePlantDraft(dirty, pending);
  async function close(trigger?: HTMLElement) {
    if (pending || saving.current) return;
    if (
      dirty &&
      !(await confirm({
        trigger,
        title: "Discard this plant?",
        description: "The photo and unsaved details will be lost.",
        confirmLabel: "Discard",
        danger: true,
      }))
    )
      return;
    allowNavigation();
    if (wish) wish.onDismiss();
    else router.back();
  }
  const generation = useRef(0);
  const suggestions = useRef(0);
  useEffect(
    () => () => {
      generation.current++;
      suggestions.current++;
    },
    [],
  );
  function clearSuggestions() {
    suggestions.current++;
    setSuggesting(false);
    setNicknameOptions([]);
  }
  function manualDetails() {
    generation.current++;
    clearSuggestions();
    setHealth(null);
    setError(null);
    setPickedCanonical(null);
    setManual(true);
    setStage("details");
  }

  async function fetchNicknameSuggestions() {
    const id = ++suggestions.current;
    setSuggesting(true);
    const picked = candidates.find((c) => c.canonical_name === pickedCanonical);
    const res = await suggestPlantNicknames({
      canonicalName: pickedCanonical ?? (manualName.trim() || null),
      commonName: picked?.common_name ?? null,
      // Avoid the current name AND anything already suggested, so re-rolling
      // yields fresh ideas rather than the same handful.
      avoid: [nickname.trim(), ...nicknameOptions.map((o) => o.name)].filter(Boolean),
    }).catch(() => null);
    if (id !== suggestions.current) return;
    setSuggesting(false);
    if (!res) return setError("Could not suggest names. Try again or type a nickname.");
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setNicknameOptions(res.data ?? []);
  }

  async function handlePhoto(next: Preview) {
    const id = ++generation.current;
    setPhoto(next.file === photo?.file ? photo : { ...next, requestId: clientRequestId() });
    setError(null);
    setHealth(null);
    setPickedCanonical(null);
    setCandidates([]);
    clearSuggestions();
    if (!aiReady) return manualDetails();
    setManual(false);
    setStage("analyzing");
    const fd = new FormData();
    fd.append("file", next.file);
    const res = await analyzePlantImage(fd).catch(() => null);
    if (generation.current !== id) return;
    if (!res?.ok || !res.data.candidates.length) {
      manualDetails();
      setError(
        res?.ok
          ? "No match. Enter a species or leave it blank. Your photo is still selected."
          : "Identification unavailable. Enter details to keep your photo, or retry identification.",
      );
      return;
    }
    setCandidates(res.data.candidates);
    setNotes(res.data.notes ?? null);
    const top = res.data.candidates[0];
    setStage("review");
    if (top.confidence < 0.6) {
      setError("Low confidence. Choose a match, enter a correction or continue without a species.");
      return;
    }
    setPickedCanonical(top.canonical_name);
    const scan = await quickScanHealth({ file: next.file, canonicalName: top.canonical_name }).catch(
      () => null,
    );
    if (id === generation.current && scan?.ok) setHealth(scan.data);
  }

  function handleSave() {
    if (pending || saving.current || stage === "saving") return;
    if (!nickname.trim()) {
      setError("Give it a nickname.");
      // Pull focus to the offending field so keyboard / screen-reader users
      // land on the input that needs fixing without hunting for it.
      nicknameRef.current?.focus();
      return;
    }
    const id = (requestId.current ??= clientRequestId());
    saving.current = true;
    setStage("saving");
    setError(null);
    clearSuggestions();
    start(async () => {
      try {
        const details = {
          requestId: id,
          nickname: nickname.trim(),
          emoji,
          canonicalName: pickedCanonical ?? (manualName.trim() || null),
          roomId,
          acquisitionSource: source,
          watering:
            addWater === undefined
              ? undefined
              : addWater
                ? { day: firstWater, intervalDays: Number(interval) }
                : null,
        };
        const result = wish
          ? await promoteToGarden(wish.id, {
              ...details,
              file: photo?.file,
              photoRequestId: photo?.requestId,
            })
          : photo
            ? await createPlantFromAnalysis({
                ...details,
                file: photo.file,
                photoRequestId: photo.requestId,
                commonName: candidates.find((c) => c.canonical_name === pickedCanonical)?.common_name ?? null,
                healthScore: health?.healthScore ?? null,
              })
            : await createPlantManual(details);
        if (!result.ok) {
          setError(result.error);
          setStage("details");
          return;
        }
        allowNavigation();
        if (wish) router.push("/plants/" + result.data);
        else router.replace("/plants/" + result.data);
      } catch {
        setError("Could not confirm the save. Check your connection and retry.");
        setStage("details");
      } finally {
        saving.current = false;
      }
    });
  }

  const hasPreview = stage !== "pick" && !!photo;
  const manualButton = (
    <Button
      className="w-full"
      size="lg"
      variant={aiReady ? "secondary" : "primary"}
      disabled={!hydrated}
      onClick={manualDetails}
    >
      Enter details manually
    </Button>
  );

  const fields = (
    <div className="plant-form">
      {stage === "details" && !photo && (
        <div className="uploadblock">
          <span className="photo blank">
            <Glyph name="garden" size={26} />
          </span>
          <div>
            <button
              className="link pick"
              type="button"
              onClick={() => {
                setError(null);
                setStage("pick");
              }}
            >
              <Camera size={18} aria-hidden />
              Choose photo
            </button>
            <span className="meta">Optional · saved to your garden</span>
          </div>
        </div>
      )}
      {stage === "pick" && (
        <div className="space-y-4 max-w-md mx-auto">
          <Card className="space-y-3 p-5">
            {!aiReady && manualButton}
            <PhotoPicker large onChoose={handlePhoto} onError={setError} />
            {aiReady && manualButton}
            {error && (
              <p className="text-sm text-(--color-warn-500)" role="alert">
                {error}
              </p>
            )}
          </Card>
          <p className="text-center text-[13px] text-(--color-ink-muted)">
            {aiReady
              ? "Selecting a photo sends a smaller copy to your AI provider for identification and a possible health estimate."
              : "Photos are optional. Add a photo to keep it with the plant, or enter details first."}
          </p>
          {photo && (
            <Button
              variant="secondary"
              onClick={() => {
                setPhoto(null);
                setError(null);
              }}
            >
              Remove selected photo
            </Button>
          )}
        </div>
      )}

      {hasPreview && (
        <aside
          className={cn("mb-4", stage === "details" || stage === "saving" ? "uploadblock" : "space-y-3")}
        >
          <div
            className={
              stage === "details" || stage === "saving"
                ? "photo"
                : "aspect-[1.8] rounded-(--radius-lg) overflow-hidden bg-(--soft)"
            }
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={photo!.url} alt="Your photo" className="h-full w-full object-cover" />
          </div>
          {stage === "analyzing" && (
            <div className="rounded-(--radius-md) bg-(--color-surface) hairline p-3 text-center text-[13px] text-(--color-ink-muted)">
              <p role="status" className="mb-3">
                Identifying species…
              </p>
              {manualButton}
              <p className="mt-2">Keep your photo and ignore the pending result.</p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="secondary"
              disabled={stage === "saving"}
              onClick={() => {
                generation.current++;
                clearSuggestions();
                setError(null);
                setStage("pick");
              }}
            >
              Change photo
            </Button>
            <Button
              type="button"
              variant="ghost"
              disabled={stage === "saving"}
              onClick={() => {
                if (pickedCanonical) setManualName(pickedCanonical);
                setPhoto(null);
                manualDetails();
              }}
            >
              Remove photo
            </Button>
          </div>
        </aside>
      )}

      {(stage === "review" || stage === "details" || stage === "saving") && (
        <div className="space-y-4 min-w-0">
          {error && (
            <p id="add-error" role="alert" className="text-sm text-(--color-warn-500)">
              {error}
            </p>
          )}
          {manual && aiReady && photo && stage === "details" && (
            <Button variant="secondary" onClick={() => handlePhoto(photo)}>
              Retry identification
            </Button>
          )}
          {stage === "review" && (
            <div className="space-y-3">
              <h2 className="text-[15px] font-semibold tracking-tight">Pick the best match</h2>
              {candidates.map((c, i) => (
                <button
                  key={c.canonical_name + i}
                  aria-pressed={pickedCanonical === c.canonical_name}
                  onClick={() => {
                    ++generation.current;
                    setHealth(null);
                    setError(null);
                    setManualName("");
                    setPickedCanonical(c.canonical_name);
                  }}
                  className={cn(
                    "w-full text-left rounded-(--radius-lg) p-4 transition",
                    pickedCanonical === c.canonical_name
                      ? "bg-(--tint) ring-2 ring-(--pine)"
                      : "bg-(--color-surface) hairline",
                  )}
                >
                  <div className="flex items-start justify-between">
                    <div className="min-w-0">
                      <p className="text-[16px] font-semibold">{c.common_name}</p>
                      <p className="text-[13px] italic text-(--color-ink-muted)">{c.canonical_name}</p>
                    </div>
                    <Chip tone="leaf">{Math.round(c.confidence * 100)}%</Chip>
                  </div>
                  <p className="mt-1.5 text-[13px] text-(--color-ink-muted)">{c.rationale}</p>
                </button>
              ))}
              <div>
                <Label htmlFor="manual">Or enter the species yourself</Label>
                <Input
                  id="manual"
                  value={manualName}
                  onChange={(e) => {
                    ++generation.current;
                    setHealth(null);
                    setError(null);
                    setManualName(e.target.value);
                    if (e.target.value) setPickedCanonical(null);
                  }}
                  placeholder="Monstera deliciosa"
                />
              </div>
              {notes && (
                <p className="rounded-(--radius-md) bg-(--color-surface-2) p-3 text-[13px] text-(--color-ink-muted)">
                  {notes}
                </p>
              )}
              <Button
                onClick={() => {
                  setError(null);
                  setStage("details");
                }}
                className="w-full"
              >
                Continue <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
          )}

          {(stage === "details" || stage === "saving") && (
            <form
              method="post"
              onSubmit={(e) => {
                e.preventDefault();
                handleSave();
              }}
            >
              <fieldset disabled={stage === "saving"} className="min-w-0">
                <div className="field">
                  <label htmlFor="new-nickname">{dialog ? "Plant name" : "Nickname"}</label>
                  <div className="name-field">
                    <input
                      id="new-nickname"
                      ref={nicknameRef}
                      required
                      maxLength={300}
                      aria-invalid={!!error && !nickname.trim()}
                      aria-describedby={error ? "add-error" : undefined}
                      value={nickname}
                      onChange={(event) => {
                        setError(null);
                        setNickname(event.target.value);
                        clearSuggestions();
                      }}
                      placeholder={
                        candidates.find((c) => c.canonical_name === pickedCanonical)?.common_name ||
                        manualName.trim() ||
                        "e.g. Monty"
                      }
                    />
                    {aiReady && (nickname || manualName || pickedCanonical) && (
                      <button
                        type="button"
                        className="icon"
                        aria-label="Suggest nicknames"
                        title="Suggest nicknames with AI"
                        disabled={suggesting}
                        aria-busy={suggesting}
                        onClick={fetchNicknameSuggestions}
                      >
                        <Sparkles size={17} aria-hidden />
                      </button>
                    )}
                  </div>
                  {nicknameOptions.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {nicknameOptions.map((opt) => (
                        <button
                          aria-pressed={nickname === opt.name}
                          type="button"
                          key={opt.name}
                          onClick={() => setNickname(opt.name)}
                          className={cn(
                            "rounded-(--radius-pill) px-3 py-1.5 text-[13px] font-medium transition",
                            nickname === opt.name
                              ? "bg-(--tint) text-(--pine)"
                              : "bg-(--color-surface) hairline hover:bg-(--color-surface-2)",
                          )}
                          title={opt.rationale}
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
                    value={pickedCanonical ?? manualName}
                    maxLength={500}
                    placeholder="Botanical or common name"
                    onChange={(event) => {
                      ++generation.current;
                      clearSuggestions();
                      setHealth(null);
                      setError(null);
                      setPickedCanonical(null);
                      setManualName(event.target.value);
                    }}
                  />
                  {aiReady && (pickedCanonical || manualName) && (
                    <small className="muted">
                      A new species name may go to your provider to suggest care. You can leave it blank.
                    </small>
                  )}
                </label>
                {health && (
                  <div className="rounded-(--radius-md) bg-(--color-surface) hairline p-3">
                    <div className="flex items-center gap-2">
                      <Stethoscope className="h-4 w-4 text-(--color-leaf-600)" />
                      <p className="text-[13px] font-medium">AI estimate · verify before treating</p>
                    </div>
                    <p className="mt-1 text-[13px] text-(--color-ink-muted)">{health.summary}</p>
                  </div>
                )}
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
                <label className="choice check-line">
                  <input
                    type="checkbox"
                    checked={addWater === true}
                    onChange={(event) => setAddWater(event.target.checked)}
                  />
                  {addWater === undefined ? "Choose a watering reminder" : "Add a watering reminder"}
                </label>
                {addWater === undefined && (
                  <p className="meta">Otherwise Sprig uses stored species care, when available.</p>
                )}
                {addWater && (
                  <div className="pair">
                    <label className="field">
                      First reminder
                      <input
                        type="date"
                        min={today}
                        required
                        value={firstWater}
                        onChange={(event) => setFirstWater(event.target.value)}
                      />
                    </label>
                    <label className="field">
                      Every (days)
                      <input
                        type="number"
                        min={intervalBounds.water[0]}
                        max={intervalBounds.water[1]}
                        step={1}
                        required
                        value={interval}
                        onChange={(event) => setInterval(event.target.value)}
                      />
                    </label>
                  </div>
                )}
                <details className="plant-options" open={!dialog || undefined}>
                  <summary>Emoji and source</summary>
                  <label className="field">
                    Plant emoji
                    <input value={emoji} onChange={(event) => setEmoji(event.target.value)} maxLength={32} />
                  </label>
                  <div>
                    <p id="source-options" className="mb-1 text-sm">
                      How did you get this plant?
                    </p>
                    <div role="group" aria-labelledby="source-options" className="flex flex-wrap gap-2">
                      {(["bought", "gifted", "propagated", "found", "other"] as const).map((opt) => (
                        <button
                          type="button"
                          key={opt}
                          aria-pressed={source === opt}
                          onClick={() => setSource(opt)}
                          className={cn(
                            "rounded-(--radius-pill) px-3 py-1.5 min-h-10 text-[13px] font-medium transition capitalize",
                            source === opt ? "bg-(--tint) text-(--pine)" : "bg-(--color-surface) hairline",
                          )}
                        >
                          {opt}
                        </button>
                      ))}
                    </div>
                  </div>
                </details>
                <div className="row foot">
                  {dialog && (
                    <Button
                      type="button"
                      variant="secondary"
                      className="flex-1"
                      onClick={(event) => void close(event.currentTarget)}
                    >
                      Cancel
                    </Button>
                  )}
                  <Button type="submit" loading={stage === "saving" || pending} className="flex-1">
                    {dialog ? "Add plant" : "Save plant"}
                  </Button>
                </div>
              </fieldset>
            </form>
          )}

          {(!dialog || !manual || stage === "review") && (
            <Button
              variant="secondary"
              disabled={stage === "saving"}
              onClick={() => {
                ++generation.current;
                clearSuggestions();
                setError(null);
                setHealth(null);
                setStage(stage === "details" && !manual ? "review" : "pick");
              }}
            >
              Back
            </Button>
          )}
        </div>
      )}
    </div>
  );
  if (!dialog) return <div className="standalone-form">{fields}</div>;
  return (
    <Dialog
      open
      title="Add a plant"
      focusSelector="#new-nickname"
      busy={pending || stage === "saving"}
      onOpenChange={(value) => {
        if (!value) void close();
      }}
      restoreFocus={
        wish?.restoreFocus ?? (() => document.getElementById("add-plant")?.focus({ preventScroll: true }))
      }
    >
      {fields}
    </Dialog>
  );
}
