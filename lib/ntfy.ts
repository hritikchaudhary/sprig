import "server-only";
import { logger, captureError } from "@/lib/logger";

export type NtfyOptions = {
  title?: string;
  message: string;
  tags?: string[];
  priority?: 1 | 2 | 3 | 4 | 5;
  clickUrl?: string;
  actions?: NtfyAction[];
  // Only used to group repeated deliveries of the same task on Web Push.
  notificationTag?: string;
};

export type NtfyAction =
  | {
      action: "view";
      label: string;
      url: string;
      clear?: boolean;
    }
  | {
      action: "http";
      label: string;
      url: string;
      method?: "GET" | "POST" | "PUT";
      headers?: Record<string, string>;
      body?: string;
      clear?: boolean;
    };

function ntfyConfig() {
  const url = (process.env.NTFY_URL?.trim() ?? "").replace(/\/$/, "");
  const topic = process.env.NTFY_TOPIC?.trim();
  return { url, topic };
}

export async function sendNotification(opts: NtfyOptions): Promise<boolean> {
  try {
    const { url, topic } = ntfyConfig();
    if (!url || !topic) return false;
    // Publish via ntfy's JSON endpoint (POST the JSON body to the ntfy root)
    // rather than HTTP headers. Header values are ByteString (Latin-1) only, so
    // a title/tag containing an emoji or em-dash throws "Cannot convert argument
    // to a ByteString". The JSON body is UTF-8, so unicode in the title /
    // message / tags is handled correctly; actions also pass as native objects.
    const payload: Record<string, unknown> = { topic, message: opts.message };
    if (opts.title) payload.title = opts.title;
    if (opts.tags && opts.tags.length) payload.tags = opts.tags;
    if (opts.priority) payload.priority = opts.priority;
    if (opts.clickUrl) payload.click = opts.clickUrl;
    if (opts.actions && opts.actions.length) payload.actions = opts.actions;

    const res = await fetch(url, {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(8000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      logger.error({ status: res.status }, "[ntfy] non-ok response");
      return false;
    }
    return true;
  } catch {
    captureError(new Error("ntfy request failed"), { scope: "ntfy.send" });
    return false;
  }
}
