// Only these categories can reach the audit log. An SDK error can include
// authorization headers, the source image, the prompt or the entire reply.
const reasons = {
  "400": "The provider rejected the request (400).",
  "401": "The provider rejected the API key (401).",
  "402": "The provider requires a billing check (402).",
  "403": "The provider denied access (403). Check permissions for this model.",
  "404": "The provider could not find the model or endpoint (404).",
  "413": "The request was too large (413).",
  "415": "The provider rejected the image format (415).",
  "422": "The provider could not process the request (422).",
  "429": "The provider reached a rate or usage limit (429). Try again later.",
  vision: "The provider says this model does not accept photos.",
  timeout: "The provider timed out.",
  unavailable: "The provider is temporarily unavailable.",
  connection: "Could not reach the provider. Check its address and network access.",
  invalid: "The provider returned an unreadable reply.",
  unknown: "Provider request failed.",
};

export type ProviderFailure = keyof typeof reasons;
export class InvalidProviderReply extends Error {}

function known(reason: string): reason is ProviderFailure {
  return Object.hasOwn(reasons, reason);
}

// The native Ollama API uses a string in "error". Other SDKs surface a
// message. Recognize only an explicit rejection, never echo either value.
function rejectsPhotos(error: object) {
  const unsupported = /\b(?:does not|doesn't) support (?:images|image inputs?|vision)(?:[.!,:]|$)/i;
  if (error instanceof Error && unsupported.test(error.message)) return true;
  if (!("responseBody" in error) || typeof error.responseBody !== "string" || error.responseBody.length > 4096)
    return false;
  try {
    const detail = JSON.parse(error.responseBody)?.error;
    return typeof detail === "string" && unsupported.test(detail);
  } catch {
    return false;
  }
}

export function providerFailure(error: unknown): ProviderFailure {
  if (error instanceof InvalidProviderReply) return "invalid";
  if (!error || typeof error !== "object") return "unknown";
  if ("name" in error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  if ("statusCode" in error && typeof error.statusCode === "number") {
    const status = String(error.statusCode);
    if ((status === "400" || status === "422") && rejectsPhotos(error)) return "vision";
    if (known(status)) return status;
    if (status === "408" || status === "504") return "timeout";
    if (error.statusCode >= 500 && error.statusCode < 600) return "unavailable";
  }
  if (error instanceof Error && error.cause && typeof error.cause === "object" && "code" in error.cause) {
    if (["ECONNREFUSED", "ENOTFOUND", "ECONNRESET", "ETIMEDOUT"].includes(String(error.cause.code)))
      return "connection";
  }
  return "unknown";
}

// Older databases can contain arbitrary upstream messages. Never display them.
export function failureDescription(reason: string | null) {
  return reasons[reason && known(reason) ? reason : "unknown"];
}
