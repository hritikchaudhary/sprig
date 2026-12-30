"use client";

import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { ExternalLink } from "lucide-react";
import { Input, Label, NativeSelect } from "@/components/ui/Field";
import { keyPage, PROVIDER_CATALOG } from "@/lib/ai/catalog";
import type { Result } from "@/lib/result";
import type { ProviderType } from "@/db/schema";

type Initial = {
  provider: ProviderType;
  id?: string;
  apiKeyTail?: string | null;
  baseUrl?: string | null;
  defaultModel?: string | null;
};

export function useProviderFields(initial: Initial = { provider: "ollama-cloud" }) {
  const [values, setValues] = useState({
    provider: initial.provider,
    apiKey: "",
    baseUrl: initial.baseUrl ?? "",
    defaultModel: initial.defaultModel ?? "",
  });
  const [models, setModels] = useState<string[] | null>(null);
  const [manual, setManual] = useState(false);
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
      setManual(false);
      setValues({ provider: fields.provider, apiKey: "", baseUrl: "", defaultModel: "" });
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
      const result: Result<string[]> = await response.json();
      if (controller.signal.aborted) return;
      if (!result.ok) return setError(result.error);
      setModels(result.data);
      setManual(false);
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
  const focusAfterToggle = useRef(false);
  useLayoutEffect(() => {
    if (!focusAfterToggle.current) return;
    focusAfterToggle.current = false;
    document.getElementById(id + "-model")?.focus({ preventScroll: true });
  }, [id, manual]);
  const { provider, apiKey, baseUrl, defaultModel } = values;
  const meta = PROVIDER_CATALOG[provider];
  const href = keyPage(provider, baseUrl);
  const canLoad =
    (!meta.needsKey || !!apiKey.trim() || !!storedKey) && (!!meta.defaultBaseUrl || !!baseUrl.trim());
  const presets = [...new Set([meta.defaultModel, meta.defaultVisionModel].filter(Boolean))];
  const options = models ?? presets;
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
      <div className="min-w-0">
        <div className="flex items-center justify-between gap-2">
          <Label className="mb-0" htmlFor={id + "-model"}>
            {modelLabel}
          </Label>
          <button
            type="button"
            className={link}
            onClick={form.load}
            disabled={disabled || loading || !canLoad}
            aria-busy={loading}
          >
            {loading ? "Loading…" : models ? "Reload models" : "Load models"}
          </button>
        </div>
        {manual ? (
          <Input
            id={id + "-model"}
            value={defaultModel}
            autoCapitalize="none"
            spellCheck={false}
            maxLength={200}
            aria-describedby={id + "-model-hint"}
            onChange={(event) => change({ defaultModel: event.target.value })}
            placeholder={meta.defaultModel || "Enter a model ID"}
          />
        ) : (
          <NativeSelect
            className="h-11"
            id={id + "-model"}
            value={defaultModel}
            aria-describedby={id + "-model-hint"}
            onChange={(event) => change({ defaultModel: event.target.value })}
          >
            <option value="">
              {meta.defaultModel ? "Default · " + meta.defaultModel : "Choose a model"}
            </option>
            {defaultModel && !options.includes(defaultModel) && (
              <option value={defaultModel}>{defaultModel} (current)</option>
            )}
            {options.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </NativeSelect>
        )}
        {form.error && (
          <p role="alert" className="mt-1 text-sm text-(--color-warn-500)">
            {form.error}
          </p>
        )}
        <p id={id + "-model-hint"} className="mt-1 text-[13px] text-(--color-ink-muted)" aria-live="polite">
          {models
            ? `${models.length} available from this provider.`
            : !canLoad
              ? "Enter the connection details to load available models."
              : "Load models to see what this provider offers."}
        </p>
        <button
          type="button"
          className={link}
          onClick={() => {
            form.cancel();
            focusAfterToggle.current = true;
            form.setManual(!manual);
          }}
        >
          {manual ? "Choose from list" : "Type manually"}
        </button>
      </div>
    </>
  );
}
