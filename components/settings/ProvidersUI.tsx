"use client";
import { clientRequestId } from "@/lib/client-request-id";
import { useState, useTransition, useRef } from "react";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input, Label, NativeSelect } from "@/components/ui/Field";
import { Chip } from "@/components/ui/Chip";
import { Dialog } from "@/components/ui/Dialog";
import { Switch } from "@/components/ui/Select";
import { useToast } from "@/components/ui/Toaster";
import { useConfirm } from "@/components/ui/ConfirmDialog";
import { ArrowDown, ArrowUp, Check, ChevronDown, Pencil, Plus, Trash, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { ProviderFields, ProviderSelect, useProviderFields } from "@/components/ProviderFields";
import { featureNames, providerOptions } from "@/lib/ai/catalog";
import { AutoTuningCard } from "@/components/settings/AutoTuningCard";
import {
  createProvider,
  deleteProvider,
  setRouting,
  testProviderById,
  testProviderInputs,
  updateProvider,
} from "@/lib/actions/providers";
import type { CallSite, ProviderType, Settings } from "@/db/schema";

type ProviderRow = {
  id: string;
  shared: boolean;
  provider: ProviderType;
  label: string;
  baseUrl: string | null;
  apiKeyTail: string | null;
  defaultModel: string | null;
  visionModel: string | null;
  enabled: boolean;
  lastUsedAt: number | null;
};

type RoutingRow = {
  id: string;
  callSite: string;
  position: number;
  credentialId: string;
  model: string | null;
  streaming: boolean | null;
};

export function ProvidersUI({
  providers,
  routing,
  settings,
  zone,
}: {
  providers: ProviderRow[];
  routing: RoutingRow[];
  settings: Settings;
  zone: string;
}) {
  const toast = useToast();
  const confirm = useConfirm();
  const [routingPending, start] = useTransition();
  const [toggling, setToggling] = useState<string>();
  const opener = useRef<HTMLButtonElement>(null);
  const addProvider = useRef<HTMLButtonElement>(null);
  const [sheetMode, setSheetMode] = useState<null | { kind: "add" } | { kind: "edit"; row: ProviderRow }>(
    null,
  );
  // NOTE: these are plain useState, deliberately NOT inside the transition.
  // React 19 defers transition state updates, so a setTesting() call inside
  // startTransition won't visually flip the button to its loading state until
  // the entire async resolves — which is exactly the bug we're fixing.
  const [testing, setTesting] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  // Provider order is advanced and rarely needed. Keep it collapsed below
  // the auto-tuning card. Same behavior on desktop and mobile (one component).
  const [routingOpen, setRoutingOpen] = useState(false);

  async function handleTest(id: string) {
    setTesting(id);
    try {
      const r = await testProviderById(id);
      if (r.ok) toast.success("Connection OK", { description: r.data.message });
      else toast.error(r.error);
    } catch {
      toast.error("Could not test the provider. Try again.");
    } finally {
      setTesting(null);
    }
  }

  async function handleDelete(p: ProviderRow, trigger: HTMLButtonElement) {
    const ok = await confirm({
      trigger,
      title: `Delete ${p.label}?`,
      description: `Disconnects this ${p.shared ? "shared" : "personal"} provider. This affects ${
        routing
          .filter((r) => r.credentialId === p.id)
          .map((r) => featureNames[r.callSite as CallSite] ?? r.callSite)
          .join(", ") || "automatic fallback"
      }. Remaining enabled providers may be used.`,
      confirmLabel: "Delete",
      danger: true,
    });
    if (!ok) return;
    setDeleting(p.id);
    try {
      const result = await deleteProvider(p.id);
      if (!result.ok) return toast.error(result.error);
      toast.success("Deleted");
      addProvider.current?.focus();
    } catch {
      toast.error("Could not delete this provider. Retry.");
    } finally {
      setDeleting(null);
    }
  }

  async function handleToggle(id: string, enabled: boolean) {
    if (toggling) return;
    setToggling(id);
    try {
      const result = await updateProvider(id, { enabled });
      if (!result.ok) return toast.error(result.error);
      toast.success(enabled ? "Enabled" : "Disabled");
    } catch {
      toast.error("Could not update the provider. Retry.");
    } finally {
      setToggling(undefined);
    }
  }

  const initialRouting: Record<string, RoutingRow[]> = {};
  for (const r of routing) (initialRouting[r.callSite] = initialRouting[r.callSite] ?? []).push(r);
  for (const key of Object.keys(initialRouting)) initialRouting[key]!.sort((a, b) => a.position - b.position);

  // Render the last committed order until the replacement transaction succeeds.
  const localRouting = initialRouting;
  const [routingError, setRoutingError] = useState("");
  function saveRoute(callSite: CallSite, next: RoutingRow[]) {
    if (routingPending) return;
    setRoutingError("");
    start(async () => {
      try {
        const result = await setRouting({
          callSite,
          entries: next.map((n) => ({
            credentialId: n.credentialId,
            model: n.model,
            streaming: n.streaming ?? true,
          })),
        });
        if (!result.ok) return setRoutingError(result.error);
        toast.success("Fallback order saved");
      } catch {
        setRoutingError("Could not save the order. Retry your change.");
      }
    });
  }

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between gap-3">
            <CardTitle>Connected providers</CardTitle>
            <Button
              ref={addProvider}
              className="shrink-0 whitespace-nowrap"
              size="sm"
              onClick={(event) => {
                opener.current = event.currentTarget;
                setSheetMode({ kind: "add" });
              }}
            >
              <Plus className="h-4 w-4" /> Add
            </Button>
          </div>
        </CardHeader>
        <CardBody>
          {providers.length === 0 ? (
            <p className="text-[13px] text-(--color-ink-muted)">No providers yet.</p>
          ) : (
            <div className="divide-y divide-(--color-border)">
              {providers.map((p) => (
                <div key={p.id} className="py-4 space-y-3">
                  {/* Identity + enable switch */}
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-[15px] font-medium truncate">{p.label}</p>
                      <p className="text-[12px] text-(--color-ink-muted) truncate">
                        {p.shared ? "Shared operator default" : "Personal"} · {p.provider}
                        {p.apiKeyTail ? ` · key ${p.apiKeyTail}` : ""}
                      </p>
                    </div>
                    <Switch
                      aria-label={`Enable ${p.label}`}
                      disabled={!!toggling}
                      checked={p.enabled}
                      onCheckedChange={(v) => handleToggle(p.id, v)}
                    />
                  </div>

                  {/* Models — own line so they never crowd the actions */}
                  <div className="flex flex-wrap gap-1.5">
                    <Chip tone="neutral">{p.defaultModel ?? "—"}</Chip>
                    {p.visionModel && p.visionModel !== p.defaultModel && (
                      <Chip tone="neutral">vision: {p.visionModel}</Chip>
                    )}
                  </div>

                  {/* Actions — right-aligned full row on mobile */}
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Test ${p.label}`}
                      loading={testing === p.id}
                      disabled={testing !== null && testing !== p.id}
                      onClick={() => handleTest(p.id)}
                    >
                      Test
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={`Edit ${p.label}`}
                      onClick={(event) => {
                        opener.current = event.currentTarget;
                        setSheetMode({ kind: "edit", row: p });
                      }}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      <span className="hidden sm:inline">Edit</span>
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      aria-label={`Delete ${p.label}`}
                      loading={deleting === p.id}
                      disabled={deleting !== null && deleting !== p.id}
                      onClick={(event) => handleDelete(p, event.currentTarget)}
                    >
                      <Trash className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>

      <AutoTuningCard settings={settings} zone={zone} />

      <Card>
        <button
          type="button"
          onClick={() => setRoutingOpen((o) => !o)}
          aria-expanded={routingOpen}
          aria-controls="routing-matrix-body"
          className="flex w-full items-center justify-between gap-3 p-5 text-left"
        >
          <span className="min-w-0">
            <span className="block text-[17px] font-semibold tracking-tight text-(--color-ink)">
              Provider order by feature{" "}
              <span className="text-[12px] font-medium text-(--color-ink-muted)">· Advanced</span>
            </span>
            <span className="mt-0.5 block text-[12px] text-(--color-ink-muted)">
              Try enabled providers from top to bottom. Empty lists use operator defaults, then available
              providers in creation order.
            </span>
          </span>
          <ChevronDown
            className={cn(
              "h-5 w-5 shrink-0 text-(--color-ink-muted) transition-transform duration-200",
              routingOpen && "rotate-180",
            )}
          />
        </button>
        {routingOpen && (
          <CardBody id="routing-matrix-body" className="space-y-4 border-t border-(--color-border)">
            <p role="status">{routingPending ? "Saving order…" : routingError}</p>
            {(Object.keys(featureNames) as CallSite[]).map((cs) => {
              const entries = localRouting[cs] ?? [];
              const name = featureNames[cs];
              const available = providers.filter(
                (p) => p.enabled && !entries.some((e) => e.credentialId === p.id),
              );
              function add(credentialId: string) {
                if (!credentialId) return;
                saveRoute(cs, [
                  ...entries,
                  {
                    id: clientRequestId(),
                    callSite: cs,
                    position: entries.length,
                    credentialId,
                    model: null,
                    streaming: true,
                  },
                ]);
              }
              return (
                <div key={cs}>
                  <div className="mb-1.5 flex flex-wrap items-baseline justify-between gap-2">
                    <p className="text-[14px] font-semibold tracking-tight">{name}</p>
                    {available.length === 1 ? (
                      <button
                        className="link max-w-full wrap-anywhere text-left"
                        disabled={routingPending}
                        onClick={() => add(available[0].id)}
                        aria-label={`Add ${available[0].label} for ${name}`}
                      >
                        + Add {available[0].label}
                      </button>
                    ) : (
                      available.length > 1 && (
                        <NativeSelect
                          aria-label={`Add fallback for ${name}`}
                          disabled={routingPending}
                          value=""
                          onChange={(e) => add(e.target.value)}
                          className="h-11 w-auto pl-2"
                        >
                          <option value="">+ Add provider</option>
                          {available.map((p) => (
                            <option key={p.id} value={p.id}>
                              {p.label}
                            </option>
                          ))}
                        </NativeSelect>
                      )
                    )}
                  </div>
                  {entries.length === 0 ? (
                    <p className="text-[12px] text-(--color-ink-muted)">
                      No provider assigned — falls back to any enabled provider.
                    </p>
                  ) : (
                    <ol className="space-y-1.5">
                      {entries.map((e, i) => {
                        const prov = providers.find((p) => p.id === e.credentialId);
                        const move = (dir: -1 | 1) => {
                          const next = [...entries];
                          const target = i + dir;
                          if (target < 0 || target >= next.length) return;
                          [next[i], next[target]] = [next[target]!, next[i]!];
                          saveRoute(cs, next);
                        };
                        const remove = () =>
                          saveRoute(
                            cs,
                            entries.filter((_, j) => j !== i),
                          );
                        const label = prov?.label ?? "Shared operator default";
                        const photo =
                          cs === "identifyPlant" || cs === "diagnosePlant" || cs === "estimateLight";
                        const model = e.model || (photo && (prov?.visionModel || prov?.defaultModel));
                        return (
                          <li
                            key={e.id}
                            className="flex items-center gap-1 rounded-(--radius-md) bg-(--color-surface-2) pl-2"
                          >
                            <span className="text-[12px] text-(--color-ink-muted)">{i + 1}.</span>
                            <span className="min-w-0 flex-1 wrap-anywhere text-[14px]">
                              {label}
                              {model && (
                                <small className="block text-(--color-ink-muted)">
                                  {model}
                                  {e.model ? " · override" : ""}
                                </small>
                              )}
                            </span>
                            <button
                              disabled={routingPending || i === 0}
                              aria-label={`Move ${label} up for ${name}`}
                              onClick={() => move(-1)}
                              className="icon disabled:opacity-40"
                            >
                              <ArrowUp className="h-3.5 w-3.5" />
                            </button>
                            <button
                              disabled={routingPending || i === entries.length - 1}
                              aria-label={`Move ${label} down for ${name}`}
                              onClick={() => move(+1)}
                              className="icon disabled:opacity-40"
                            >
                              <ArrowDown className="h-3.5 w-3.5" />
                            </button>
                            <button
                              disabled={routingPending}
                              aria-label={`Remove ${label} from ${name}`}
                              onClick={remove}
                              className="icon"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </li>
                        );
                      })}
                    </ol>
                  )}
                </div>
              );
            })}
          </CardBody>
        )}
      </Card>

      {sheetMode && (
        <ProviderSheet
          mode={sheetMode}
          restoreFocus={() => opener.current?.focus()}
          onClose={() => setSheetMode(null)}
        />
      )}
    </div>
  );
}

function ProviderSheet({
  restoreFocus,
  mode,
  onClose,
}: {
  restoreFocus: () => void;
  mode: { kind: "add" } | { kind: "edit"; row: ProviderRow };
  onClose: () => void;
}) {
  const isEdit = mode.kind === "edit";
  const [pending, start] = useTransition();
  const form = useProviderFields(isEdit ? mode.row : undefined);
  const { provider, apiKey, baseUrl, defaultModel, visionModel } = form.values;
  const loadingModels = form.loading;
  const [label, setLabel] = useState(isEdit ? mode.row.label : "Ollama Cloud");
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<null | { ok: boolean; message: string }>(null);
  const toast = useToast();

  const revision = useRef(0);
  const [error, setError] = useState("");
  const [dirty, setDirty] = useState(false);
  const confirm = useConfirm();
  function clearTestResult() {
    revision.current++;
    setDirty(true);
    setError("");
    setTestResult(null);
    setTesting(false);
  }
  const params = {
    provider,
    baseUrl: baseUrl.trim() || undefined,
    apiKey: apiKey || undefined,
    defaultModel: defaultModel.trim(),
    visionModel: visionModel.trim(),
  };
  const credentialId = isEdit ? mode.row.id : undefined;
  async function handleTest() {
    const id = ++revision.current;
    setTesting(true);
    setTestResult(null);
    try {
      const result = await testProviderInputs({ ...params, credentialId });
      if (id === revision.current)
        setTestResult({ ok: result.ok, message: result.ok ? result.data.message : result.error });
    } catch {
      if (id === revision.current)
        setTestResult({ ok: false, message: "Could not connect. Retry the test." });
    } finally {
      if (id === revision.current) setTesting(false);
    }
  }
  function handleSave() {
    if (pending || testing || loadingModels) return;
    revision.current++;
    setError("");
    start(async () => {
      try {
        const result = isEdit
          ? await updateProvider(mode.row.id, { ...params, label })
          : await createProvider({ ...params, label });
        if (!result.ok) return setError(result.error);
        toast.success(isEdit ? "Provider updated" : "Provider added");
        form.edit({ apiKey: "" });
        onClose();
      } catch {
        setError("Could not save the provider. Check your connection and retry.");
      }
    });
  }
  async function dismiss() {
    if (
      pending ||
      (dirty && !(await confirm({ title: "Discard provider edits?", confirmLabel: "Discard", danger: true })))
    )
      return;
    revision.current++;
    form.edit({ apiKey: "" });
    onClose();
  }
  return (
    <Dialog
      open={true}
      busy={pending}
      restoreFocus={restoreFocus}
      onOpenChange={(v) => {
        if (!v) void dismiss();
      }}
      className="max-h-[calc(100dvh-1.5rem)]"
      title={isEdit ? `Edit ${mode.row.label}` : "Add provider"}
    >
      <form
        className="space-y-2"
        onSubmit={(e) => {
          e.preventDefault();
          handleSave();
        }}
      >
        {!isEdit && (
          <ProviderSelect
            value={provider}
            onChange={(provider) => {
              form.edit({ provider });
              clearTestResult();
              setLabel(providerOptions.find((p) => p.value === provider)?.label ?? provider);
            }}
          />
        )}

        <div>
          <Label htmlFor="provider-label">Display label</Label>
          <Input
            id="provider-label"
            required
            value={label}
            onChange={(e) => {
              setLabel(e.target.value);
              clearTestResult();
            }}
          />
        </div>

        <ProviderFields
          form={form}
          modelLabel="Model"
          disabled={pending || testing}
          onEdit={clearTestResult}
        />
        {error && <p role="alert">{error}</p>}
        {testResult && (
          <div
            role="status"
            className={
              "rounded-(--radius-md) p-3 text-[13px] " +
              (testResult.ok
                ? "bg-(--color-leaf-500)/12 text-(--color-leaf-700)"
                : "bg-(--color-warn-500)/12 text-(--color-warn-500)")
            }
          >
            <p className="font-medium">{testResult.ok ? "Connection OK" : "Connection failed"}</p>
            <p className="opacity-90">{testResult.message}</p>
          </div>
        )}

        <div className="flex gap-2 pt-2">
          <Button
            variant="secondary"
            className="flex-1"
            type="button"
            onClick={handleTest}
            loading={testing}
            disabled={pending || loadingModels}
          >
            Test
          </Button>
          <Button className="flex-1" type="submit" loading={pending} disabled={testing || loadingModels}>
            <Check className="h-4 w-4" /> {isEdit ? "Save changes" : "Add"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
