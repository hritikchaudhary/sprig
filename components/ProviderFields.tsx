"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Input, Label, NativeSelect } from "@/components/ui/Field";
import { keyPage, PROVIDER_CATALOG, providerOptions } from "@/lib/ai/catalog";
import type { Result } from "@/lib/result";
import type { ProviderType } from "@/db/schema";

export function ProviderSelect({
  value,
  onChange,
}: {
  value: ProviderType;
  onChange: (value: ProviderType) => void;
}) {
  const id = useId();
  return (
    <div>
      <Label htmlFor={id}>Provider</Label>
      <NativeSelect id={id} value={value} onChange={(e) => onChange(e.target.value as ProviderType)}>
        {providerOptions.map((p) => (
          <option key={p.value} value={p.value}>
            {p.label}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}

type Initial = {
  provider: ProviderType;
  id?: string;
  apiKeyTail?: string | null;
  baseUrl?: string | null;
  defaultModel?: string | null;
  visionModel?: string | null;
};

export function useProviderFields(initial: Initial = { provider: "ollama-cloud" }) {
  const [values, setValues] = useState({
    provider: initial.provider,
    apiKey: "",
    baseUrl: initial.baseUrl ?? "",
    defaultModel: initial.defaultModel ?? "",
    visionModel: initial.visionModel ?? "",
  });
  const [models, setModels] = useState<{ names: string[]; textOnly: string[] } | null>(null);
  const [manual, setManual] = useState({ defaultModel: false, visionModel: false });
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  function cancel() {
    request.current?.abort();
    request.current = null;
    setError("");
    setLoading(false);
  }

  function edit(fields: Partial<typeof values>) {
    cancel();
    if (fields.provider || fields.apiKey !== undefined || fields.baseUrl !== undefined) setModels(null);
    if (fields.provider) {
      setManual({ defaultModel: false, visionModel: false });
      setValues({ provider: fields.provider, apiKey: "", baseUrl: "", defaultModel: "", visionModel: "" });
    } else setValues((current) => ({ ...current, ...fields }));
  }

  async function load() {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/providers/models", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        cache: "no-store",
        redirect: "error",
        signal: controller.signal,
        body: JSON.stringify({
          credentialId: initial.id,
          provider: values.provider,
          baseUrl: values.baseUrl.trim() || undefined,
          apiKey: values.apiKey || undefined,
        }),
      });
      const result: Result<string[]> & { textOnly?: string[] } = await response.json();
      if (controller.signal.aborted) return;
      if (!result.ok) return setError(result.error);
      setModels({ names: result.data, textOnly: result.textOnly ?? [] });
      setManual({ defaultModel: false, visionModel: false });
    } catch {
      if (!controller.signal.aborted) setError("Could not load models. Retry or type one manually.");
    } finally {
      if (!controller.signal.aborted) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  return {
    values,
    edit,
    cancel,
    manual,
    setManual,
    loading,
    models,
    error,
    load,
    storedKey: initial.apiKeyTail,
  };
}

const link =
  "inline-flex min-h-11 items-center gap-1 text-[13px] font-medium text-(--color-leaf-700) underline underline-offset-4 disabled:text-(--color-ink-muted) disabled:no-underline";

export function ProviderFields({
  form,
  modelLabel,
  disabled = false,
  onEdit,
}: {
  form: ReturnType<typeof useProviderFields>;
  modelLabel: string;
  disabled?: boolean;
  onEdit?: () => void;
}) {
  const id = useId();
  const { values, models, manual, loading, storedKey } = form;
  const focusAfterToggle = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!focusAfterToggle.current) return;
    document.getElementById(focusAfterToggle.current)?.focus({ preventScroll: true });
    focusAfterToggle.current = null;
  }, [id, manual]);
  const { provider, apiKey, baseUrl } = values;
  const meta = PROVIDER_CATALOG[provider];
  const href = keyPage(provider, baseUrl);
  const canLoad =
    (!meta.needsKey || !!apiKey.trim() || !!storedKey) && (!!meta.defaultBaseUrl || !!baseUrl.trim());
  const presets = [...new Set([meta.defaultModel, meta.defaultVisionModel].filter(Boolean))];
  const names = models?.names ?? presets;
  const photoModel = values.visionModel.trim() || values.defaultModel.trim() || meta.defaultModel;
  const textOnly = models?.textOnly.includes(photoModel);
  const change = (value: Partial<typeof values>) => {
    form.edit(value);
    onEdit?.();
  };
  return (
    <>
      {(provider === "openai-compatible" || provider === "ollama-local") && (
        <div>
          <Label htmlFor={id + "-url"}>Base URL</Label>
          <Input
            id={id + "-url"}
            value={baseUrl}
            type="url"
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => change({ baseUrl: e.target.value })}
            placeholder={meta.defaultBaseUrl ?? "https://provider.example/v1"}
          />
        </div>
      )}
      {meta.needsKey ? (
        <div>
          <div className="flex items-center justify-between gap-2">
            <Label className="mb-0" htmlFor={id + "-key"}>
              API key
            </Label>
            {href && (
              <a href={href} className={link} target="_blank" rel="noopener noreferrer">
                Get API key <ExternalLink className="size-3.5" aria-hidden />
              </a>
            )}
          </div>
          <Input
            id={id + "-key"}
            type="password"
            autoComplete="off"
            spellCheck={false}
            value={apiKey}
            aria-describedby={id + "-key-hint"}
            onChange={(e) => change({ apiKey: e.target.value })}
            placeholder={storedKey ? `Currently ${storedKey} — leave blank to keep` : "Paste your API key"}
          />
          <p className="mt-1 text-[13px] text-(--color-ink-muted)" id={id + "-key-hint"}>
            {storedKey
              ? "Leave blank to keep the saved key. Changing the endpoint requires a new key."
              : href
                ? "Encrypted when saved. The provider may charge for AI use."
                : "Get a key from the service that hosts your base URL."}
          </p>
        </div>
      ) : (
        <p className="text-[13px] text-(--color-ink-muted)">Local Ollama needs no API key.</p>
      )}
      {(["defaultModel", "visionModel"] as const).map((field) => {
        const vision = field === "visionModel";
        const fieldId = id + (vision ? "-vision" : "-model");
        const options = vision && models ? names.filter((name) => !models.textOnly.includes(name)) : names;
        const value = values[field];
        const input = {
          id: fieldId,
          value,
          "aria-describedby": fieldId + "-hint",
          disabled,
          onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
            change({ [field]: event.target.value }),
        };
        return (
          <div className="min-w-0" key={field}>
            <div className="flex items-center justify-between gap-2">
              <Label className="mb-0" htmlFor={fieldId}>
                {vision ? "Vision model" : modelLabel}
              </Label>
              {!vision && (
                <button
                  type="button"
                  className={link}
                  onClick={form.load}
                  disabled={disabled || loading || !canLoad}
                  aria-busy={loading}
                >
                  {loading ? "Loading…" : models ? "Reload models" : "Load models"}
                </button>
              )}
            </div>
            {!options.length || manual[field] ? (
              <Input
                {...input}
                autoCapitalize="none"
                spellCheck={false}
                maxLength={200}
                placeholder={vision ? "Same as default model" : meta.defaultModel || "Enter a model ID"}
              />
            ) : (
              <NativeSelect className="h-11" {...input}>
                <option value="">
                  {vision
                    ? "Same as default model"
                    : meta.defaultModel
                      ? "Default · " + meta.defaultModel
                      : "Choose a model"}
                </option>
                {value && !options.includes(value) && <option value={value}>{value} (current)</option>}
                {options.map((option) => (
                  <option key={option} value={option}>
                    {option}
                  </option>
                ))}
              </NativeSelect>
            )}
            {!vision && form.error && (
              <p role="alert" className="mt-1 text-sm text-(--color-warn-500)">
                {form.error}
              </p>
            )}
            <p
              id={fieldId + "-hint"}
              className={
                "mt-1 text-[13px] wrap-anywhere " +
                (vision && textOnly ? "text-(--color-warn-500)" : "text-(--color-ink-muted)")
              }
              aria-live="polite"
            >
              {vision
                ? textOnly
                  ? `${photoModel} does not accept photos. Choose a vision model for identification and diagnosis.`
                  : photoModel
                    ? `Photos use ${photoModel} unless a feature has its own model.`
                    : "Choose a model that accepts photos for identification and diagnosis."
                : models
                  ? `${models.names.length} available from this provider.`
                  : !canLoad
                    ? "Enter the connection details to load available models."
                    : "Load models to see what this provider offers."}
            </p>
            {options.length > 0 && (
              <button
                type="button"
                className={link}
                disabled={disabled}
                onClick={() => {
                  form.cancel();
                  focusAfterToggle.current = fieldId;
                  form.setManual({ ...manual, [field]: !manual[field] });
                }}
              >
                {vision
                  ? manual[field]
                    ? "Choose vision model from list"
                    : "Type vision model manually"
                  : manual[field]
                    ? "Choose from list"
                    : "Type manually"}
              </button>
            )}
          </div>
        );
      })}
    </>
  );
}
