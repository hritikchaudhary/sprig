"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { useHydrated } from "@/lib/use-hydrated";
import { ArrowRight, Check, Pencil, Plus, X, ChevronDown, Settings2 } from "lucide-react";
import { SprigWordmark } from "@/components/ui/SprigMark";
import { Button } from "@/components/ui/Button";
import { Input, Label } from "@/components/ui/Field";
import { Select } from "@/components/ui/Select";
import { completeOnboarding } from "@/lib/actions/onboarding";
import { clearSetup, setupKey } from "@/lib/setup-session";
import { z } from "zod";
import { cn } from "@/lib/utils";

import { ProviderFields, useProviderFields } from "@/components/ProviderFields";
import { providerOptions } from "@/lib/ai/catalog";
import { CityPicker } from "@/components/CityPicker";
import type { CityChoice } from "@/lib/location";

type Step = 0 | 1 | 2 | 3 | 4;
const LAST_STEP: Step = 4;

const EXPERIENCE_OPTIONS = [
  { value: "beginner", label: "Beginner", emoji: "🌱" },
  { value: "intermediate", label: "Intermediate", emoji: "🌿" },
  { value: "advanced", label: "Advanced", emoji: "🌳" },
] as const;

type Props = { configured: boolean; scope: string };
const draftSchema = z.strictObject({
  scope: z.string(),
  step: z.int().min(0).max(LAST_STEP),
  cityQuery: z.string().max(200),
  city: z
    .strictObject({
      name: z.string().max(300),
      lat: z.number().min(-90).max(90).nullable(),
      lon: z.number().min(-180).max(180).nullable(),
    })
    .refine((city) => (city.lat === null) === (city.lon === null))
    .nullable(),
  rooms: z
    .array(z.strictObject({ name: z.string().min(1).max(200), emoji: z.string().max(32).optional() }))
    .max(100),
  newRoom: z.string().max(200),
  newRoomEmoji: z.string().max(32),
  editing: z.int().min(0).nullable(),
  experience: z.enum(["beginner", "intermediate", "advanced"]),
  withoutAI: z.boolean(),
});

function restore(scope: string) {
  try {
    const raw = sessionStorage.getItem(setupKey);
    if (!raw) return;
    const parsed = draftSchema.safeParse(JSON.parse(raw));
    if (parsed.success && parsed.data.scope === scope) return parsed.data;
  } catch {
    /* A damaged draft or blocked storage must not block setup. */
  }
}

export function OnboardingWizard(props: Props) {
  const hydrated = useHydrated();
  return hydrated ? (
    <Steps key={props.scope} {...props} />
  ) : (
    <p className="p-5" role="status">
      Preparing setup…
    </p>
  );
}

function Steps({ configured, scope }: Props) {
  const [saved] = useState(() => restore(scope));
  const [step, setStep] = useState<Step>((saved?.step ?? 0) as Step);
  const [pending, start] = useTransition();
  const [destination, setDestination] = useState("");
  const [error, setError] = useState<string | null>(null);
  const completed = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const roomField = useRef<HTMLInputElement>(null);
  const [editing, setEditing] = useState<number | null>(
    saved?.editing != null && saved.rooms[saved.editing] ? saved.editing : null,
  );

  const [cityQuery, setCityQuery] = useState(saved?.cityQuery ?? "");
  const [city, setCity] = useState<CityChoice | null>(() => {
    const item = saved?.city;
    if (!item) return null;
    if (item.lat == null || item.lon == null) return { name: item.name, lat: null, lon: null };
    return { name: item.name, lat: item.lat, lon: item.lon };
  });

  // rooms
  const [rooms, setRooms] = useState<{ name: string; emoji?: string }[]>(
    saved?.rooms ?? [
      { name: "Living room", emoji: "🛋️" },
      { name: "Balcony", emoji: "☀️" },
      { name: "Bedroom", emoji: "🛏️" },
    ],
  );
  const [newRoom, setNewRoom] = useState(saved?.newRoom ?? "");
  const [newRoomEmoji, setNewRoomEmoji] = useState(saved?.newRoomEmoji ?? "🪴");

  // experience
  const [experience, setExperience] = useState<"beginner" | "intermediate" | "advanced">(
    saved?.experience ?? "beginner",
  );

  // provider (optional — sensible default is configured server-side)
  const [showAdvanced, setShowAdvanced] = useState(false);
  const providerForm = useProviderFields();
  const { provider, apiKey, baseUrl, defaultModel, visionModel } = providerForm.values;
  const addProvider = showAdvanced && (provider === "ollama-local" || !!apiKey.trim());
  const validProvider =
    addProvider && (provider !== "openai-compatible" || (!!baseUrl.trim() && !!defaultModel.trim()));

  const [withoutAI, setWithoutAI] = useState(saved?.withoutAI ?? !configured);
  const previous = useRef(step);
  useEffect(() => {
    if (previous.current !== step) {
      previous.current = step;
      heading.current?.focus({ preventScroll: true });
      window.scrollTo({ top: 0, behavior: "instant" });
    }
  }, [step]);
  useEffect(() => {
    if (completed.current) return;
    // Revisit provider choice after reload if a key was needed to finish.
    const resume = step === 4 && !withoutAI && (showAdvanced || !configured) ? 3 : step;
    try {
      sessionStorage.setItem(
        setupKey,
        JSON.stringify({
          scope,
          step: resume,
          cityQuery,
          city,
          rooms,
          newRoom,
          newRoomEmoji,
          editing,
          experience,
          withoutAI,
        }),
      );
    } catch {
      /* Setup remains fully usable with in-memory state. */
    }
  }, [
    scope,
    step,
    cityQuery,
    city,
    rooms,
    newRoom,
    newRoomEmoji,
    editing,
    experience,
    withoutAI,
    showAdvanced,
    configured,
  ]);
  function resetRoom() {
    setEditing(null);
    setNewRoom("");
    setNewRoomEmoji("🪴");
    setError(null);
  }
  function addRoom() {
    const name = newRoom.trim();
    const duplicate = rooms.some(
      (r, index) => index !== editing && r.name.toLowerCase() === name.toLowerCase(),
    );
    if (!name || duplicate || (editing === null && rooms.length >= 100)) {
      setError(
        !name
          ? "Enter a room name."
          : duplicate
            ? "This room is already listed."
            : "You can set up to 100 rooms here.",
      );
      roomField.current?.focus();
      return false;
    }
    const item = { name, emoji: newRoomEmoji };
    setRooms(
      editing === null ? [...rooms, item] : rooms.map((room, index) => (index === editing ? item : room)),
    );
    resetRoom();
    roomField.current?.focus();
    return true;
  }
  function next() {
    if (step === 1 && (editing !== null || newRoom.trim()) && !addRoom()) return;
    setError(null);
    setStep((s) => Math.min(LAST_STEP, s + 1) as Step);
  }
  function back() {
    providerForm.cancel();
    setError(null);
    setStep((s) => Math.max(0, s - 1) as Step);
  }

  // Persist everything, then route. Pass `then` for where to land — the
  // emotional payoff sends the user straight into the add-plant flow; the
  // quieter "later" path just drops them on the home garden view.
  function finish(then: "/" | "/plants/new", skipSetup = false) {
    if (pending || completed.current) return;
    setDestination(then);
    setError(null);
    start(async () => {
      try {
        const enableAI = !skipSetup && !withoutAI;
        const location = skipSetup ? null : city;
        const result = await completeOnboarding({
          aiEnabled: enableAI,
          homeCity: location?.name ?? null,
          homeLat: location?.lat ?? null,
          homeLon: location?.lon ?? null,
          experienceLevel: experience,
          rooms: skipSetup ? [] : rooms,
          // Only forward a provider when the advanced section was used and a
          // usable credential was actually entered. Otherwise the app keeps
          // its sensible default and the user wires this up later in Settings.
          provider:
            enableAI && validProvider
              ? {
                  provider,
                  label: providerOptions.find((p) => p.value === provider)?.label ?? provider,
                  apiKey: apiKey || undefined,
                  baseUrl: baseUrl || undefined,
                  defaultModel: defaultModel || undefined,
                  visionModel,
                }
              : undefined,
        });
        if (!result.ok) return setError(result.error);
        completed.current = true;
        clearSetup();
        providerForm.edit({ apiKey: "" });
        // Fetch the chosen page with fresh settings. Re-rendering the completed
        // wizard first would redirect to Today and race the Add destination.
        window.location.replace(then);
      } catch {
        setError("Could not finish. Check your settings and retry.");
      }
    });
  }

  return (
    <div className="entry-page setup-page">
      <div className="entry-form">
        <header className="entry-heading">
          <SprigWordmark />
          <p role="status" className="text-sm">
            Step {step + 1} of 5
          </p>
          <h1 ref={heading} tabIndex={-1} className="entry-title">
            {step === 0 && "Welcome"}
            {step === 1 && "Your rooms"}
            {step === 2 && "How much do you garden?"}
            {step === 3 && "Optional AI tools"}
            {step === 4 && "You're all set"}
          </h1>
          <p className="entry-detail">
            {step === 0 &&
              "Keep the city you type, choose a suggestion for local weather or skip this step. Open-Meteo receives your search."}
            {step === 1 && "Tag plants by room so you know where to water."}
            {step === 2 && "Choose the experience level shown in your profile."}
            {step === 3 && "You can always add or change a provider in Settings."}
            {step === 4 && "Start by adding a plant, or come back to it later."}
          </p>
          <div className="mt-6 flex gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => (
              <div
                key={i}
                className={cn(
                  "h-1.5 flex-1 rounded-full transition-colors",
                  i <= step ? "bg-(--pine)" : "bg-(--line)",
                )}
              />
            ))}
          </div>
        </header>

        {step === 0 && (
          <fieldset disabled={pending} className="min-w-0">
            <CityPicker
              id="city"
              label="Home city"
              query={cityQuery}
              choice={city}
              onEdit={setCityQuery}
              onChoose={setCity}
            />
          </fieldset>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                addRoom();
              }}
            >
              <Label htmlFor="room-name">{editing === null ? "Add a room" : "Room name"}</Label>
              <div className="flex gap-2">
                <Input
                  aria-label="Room emoji"
                  value={newRoomEmoji}
                  onChange={(event) => setNewRoomEmoji(event.target.value)}
                  maxLength={32}
                  className="w-14 shrink-0 text-center"
                />
                <Input
                  ref={roomField}
                  id="room-name"
                  className="min-w-0"
                  value={newRoom}
                  maxLength={200}
                  onChange={(event) => {
                    setNewRoom(event.target.value);
                    setError(null);
                  }}
                  placeholder="Kitchen"
                />
                <Button
                  type="submit"
                  size="icon"
                  variant="secondary"
                  aria-label={editing === null ? "Add room" : "Save room"}
                  className="shrink-0"
                >
                  {editing === null ? <Plus className="size-4" /> : <Check className="size-4" />}
                </Button>
              </div>
              {editing !== null && (
                <Button type="button" variant="ghost" onClick={resetRoom}>
                  Cancel room edit
                </Button>
              )}
            </form>
            <ul className="divide-y divide-(--color-border)">
              {rooms.map((room, index) => (
                <li key={room.name} className="flex items-center gap-1 py-1">
                  <span aria-hidden="true">{room.emoji}</span>
                  <span className="min-w-0 flex-1 wrap-anywhere">{room.name}</span>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Edit ${room.name}`}
                    onClick={() => {
                      setEditing(index);
                      setNewRoom(room.name);
                      setNewRoomEmoji(room.emoji ?? "🪴");
                      setError(null);
                      roomField.current?.focus();
                    }}
                  >
                    <Pencil className="size-4" />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Remove ${room.name}`}
                    onClick={() => {
                      if (editing === index) resetRoom();
                      else if (editing !== null && index < editing) setEditing(editing - 1);
                      setRooms(rooms.filter((_, position) => index !== position));
                      roomField.current?.focus();
                    }}
                  >
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {step === 2 && (
          <fieldset className="grid gap-3">
            <legend className="sr-only">Gardening experience</legend>
            {EXPERIENCE_OPTIONS.map((opt) => (
              <label
                key={opt.value}
                className={cn(
                  "flex cursor-pointer items-center gap-3 rounded-(--radius-lg) p-4 transition-colors",
                  experience === opt.value
                    ? "bg-(--color-leaf-500)/10 ring-2 ring-(--color-leaf-700)"
                    : "bg-(--color-surface) hairline",
                )}
              >
                <span aria-hidden="true" className="text-3xl">
                  {opt.emoji}
                </span>
                <span className="flex-1 text-[17px] font-medium">{opt.label}</span>
                <input
                  type="radio"
                  className="size-5 accent-(--color-leaf-700)"
                  name="experience"
                  value={opt.value}
                  checked={experience === opt.value}
                  onChange={() => setExperience(opt.value)}
                />
              </label>
            ))}
          </fieldset>
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p>
              {configured ? "A provider is available." : "No provider is configured."} AI tools can send plant
              details and photos to your selected provider.
            </p>
            <Button
              variant="secondary"
              onClick={() => {
                providerForm.edit({ apiKey: "" });
                setWithoutAI(true);
                next();
              }}
            >
              Continue without AI
            </Button>
            {/* Advanced, collapsible — for people who want their own keys now. */}
            <button
              type="button"
              onClick={() => {
                providerForm.cancel();
                setShowAdvanced((v) => !v);
              }}
              aria-expanded={showAdvanced}
              className={cn(
                "flex w-full items-center justify-between rounded-(--radius-lg) px-4 py-3 text-left transition",
                "bg-(--color-surface) hairline hover:bg-(--color-surface-2)",
              )}
            >
              <span className="flex items-center gap-2.5 text-[15px] font-medium text-(--color-ink)">
                <Settings2 className="h-4 w-4 text-(--color-ink-muted)" />
                Use my own AI provider
              </span>
              <ChevronDown
                className={cn(
                  "h-4 w-4 text-(--color-ink-muted) transition-transform",
                  showAdvanced && "rotate-180",
                )}
              />
            </button>

            {showAdvanced && (
              <div className="space-y-4 rounded-(--radius-lg) bg-(--color-surface) hairline p-4">
                <div>
                  <Label htmlFor="provider">Provider</Label>
                  <Select
                    id="provider"
                    aria-label="Provider"
                    value={provider}
                    onValueChange={(v) => {
                      const selected = providerOptions.find((p) => p.value === v);
                      if (selected && selected.value !== provider)
                        providerForm.edit({ provider: selected.value });
                    }}
                    items={providerOptions}
                  />
                </div>
                <ProviderFields form={providerForm} modelLabel="Default model" />
                <p className="text-[13px] text-(--color-ink-muted)">
                  Saved with onboarding. You can change or remove it later in Settings.
                </p>
              </div>
            )}
          </div>
        )}

        {step === 4 && (
          <div className="text-center">
            <div className="space-y-3">
              <Button
                onClick={() => finish("/plants/new")}
                loading={pending && destination === "/plants/new"}
                disabled={pending}
                size="lg"
                className="w-full"
              >
                <Plus className="h-5 w-5" /> Add my first plant
              </Button>
              <Button
                variant="ghost"
                onClick={() => finish("/")}
                loading={pending && destination === "/"}
                disabled={pending}
                className="w-full"
              >
                I&apos;ll do this later
              </Button>
              <Button disabled={pending} variant="ghost" onClick={back}>
                Back
              </Button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-4 rounded-(--radius-md) bg-(--color-warn-500)/10 p-3 text-[13px] text-(--color-warn-500)"
          >
            {error}
          </div>
        )}

        {/* The final step carries its own CTAs, so the standard nav bar is hidden there. */}
        {step < LAST_STEP && (
          <div className="entry-nav">
            {step === 0 ? (
              <Button
                variant="ghost"
                className="px-2"
                disabled={pending}
                onClick={() => {
                  setCity(null);
                  next();
                }}
              >
                Skip location
              </Button>
            ) : (
              <Button variant="ghost" onClick={back} disabled={pending}>
                Back
              </Button>
            )}
            <Button
              onClick={() => {
                if (step === 3) setWithoutAI(false);
                next();
              }}
              disabled={
                (step === 0 && !city) ||
                pending ||
                (step === 3 && (providerForm.loading || (addProvider ? !validProvider : !configured)))
              }
            >
              {step === 3 ? "Enable AI" : "Continue"} <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        )}
        {step === 0 && !cityQuery.trim() && (
          <div className="mt-6 border-t border-(--line) pt-5">
            <Button
              className="w-full"
              variant="secondary"
              loading={pending}
              onClick={() => finish("/plants/new", true)}
            >
              <Plus className="size-4" aria-hidden /> Skip setup and add a plant
            </Button>
            <p className="meta mt-2 text-center">
              Location and AI stay off. You can set up rooms and preferences in Settings.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
