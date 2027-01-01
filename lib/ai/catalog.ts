import type { CallSite, ProviderType } from "@/db/schema";

// Public defaults used by both the server and the provider form. Never include credentials.
export type ProviderMeta = {
  type: ProviderType;
  label: string;
  defaultBaseUrl: string | null;
  defaultModel: string;
  defaultVisionModel: string;
  needsKey: boolean;
  supportsVision: boolean;
  supportsTools: boolean;
};

export const PROVIDER_CATALOG: Record<ProviderType, ProviderMeta> = {
  "ollama-cloud": {
    type: "ollama-cloud",
    label: "Ollama Cloud",
    defaultBaseUrl: "https://ollama.com/api",
    defaultModel: "kimi-k2.6:cloud",
    defaultVisionModel: "kimi-k2.6:cloud",
    needsKey: true,
    supportsVision: true,
    supportsTools: true,
  },
  "ollama-local": {
    type: "ollama-local",
    label: "Local Ollama",
    defaultBaseUrl: "http://host.docker.internal:11434/api",
    defaultModel: "llama3.2-vision",
    defaultVisionModel: "llama3.2-vision",
    needsKey: false,
    supportsVision: true,
    supportsTools: true,
  },
  openai: {
    type: "openai",
    label: "OpenAI",
    defaultBaseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4o-mini",
    defaultVisionModel: "gpt-4o",
    needsKey: true,
    supportsVision: true,
    supportsTools: true,
  },
  anthropic: {
    type: "anthropic",
    label: "Anthropic (Claude)",
    defaultBaseUrl: "https://api.anthropic.com",
    defaultModel: "claude-sonnet-4-6",
    defaultVisionModel: "claude-sonnet-4-6",
    needsKey: true,
    supportsVision: true,
    supportsTools: true,
  },
  google: {
    type: "google",
    label: "Google (Gemini)",
    defaultBaseUrl: "https://generativelanguage.googleapis.com",
    defaultModel: "gemini-2.5-flash",
    defaultVisionModel: "gemini-2.5-pro",
    needsKey: true,
    supportsVision: true,
    supportsTools: true,
  },
  "openai-compatible": {
    type: "openai-compatible",
    label: "OpenAI-compatible (custom)",
    defaultBaseUrl: null,
    defaultModel: "",
    defaultVisionModel: "",
    needsKey: true,
    supportsVision: false,
    supportsTools: true,
  },
};

export const providerOptions = (
  [
    { value: "ollama-cloud", emoji: "🦙" },
    { value: "openai", emoji: "🟢" },
    { value: "anthropic", emoji: "🟣" },
    { value: "google", emoji: "🔵" },
    { value: "ollama-local", emoji: "💻" },
    { value: "openai-compatible", emoji: "⚙️" },
  ] as const
).map(({ value, emoji }) => {
  const { type, label } = PROVIDER_CATALOG[value];
  return { value: type, label, emoji };
});

// Keep key-management links independent of user-entered URLs. A gateway may
// require its own key even when it uses another provider's API format.
const keyPages = new Map([
  ["https://ollama.com", "https://ollama.com/settings/keys"],
  ["https://api.openai.com", "https://platform.openai.com/api-keys"],
  ["https://api.anthropic.com", "https://platform.claude.com/keys/api-keys"],
  ["https://generativelanguage.googleapis.com", "https://aistudio.google.com/apikey"],
  ["https://openrouter.ai", "https://openrouter.ai/settings/keys"],
  ["https://api.groq.com", "https://console.groq.com/keys"],
]);

export function keyPage(provider: ProviderType, baseUrl: string) {
  const meta = PROVIDER_CATALOG[provider];
  const endpoint = baseUrl.trim() || meta.defaultBaseUrl;
  if (!meta.needsKey || !endpoint || !URL.canParse(endpoint)) return;
  const url = new URL(endpoint);
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return;
  return keyPages.get(url.origin);
}

export const featureNames: Record<CallSite, string> = {
  identifyPlant: "Plant identification",
  chatAboutPlant: "Plant chat",
  diagnosePlant: "Plant diagnosis",
  generateCareProfile: "Care profile",
  generateCareGuide: "Care guide",
  optimizeSchedule: "Schedule suggestions",
  estimateLight: "Light estimate",
  suggestNicknames: "Nickname suggestions",
  recommendPlants: "Plant recommendations",
};
