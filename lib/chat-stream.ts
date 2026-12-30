// The browser requests framed replies. A proxy that truncates a successful
// HTTP response can produce an ordinary EOF, so require a separate finish
// record. Model text is always JSON-encoded inside a text field.
export const chatMediaType = "application/x-ndjson";

export async function readChatReply(body: ReadableStream<Uint8Array>, append: (delta: string) => void) {
  const reader = body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let buffer = "";
  let finished = false;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      const lines = (buffer + decoder.decode(value, { stream: true })).split("\n");
      buffer = lines.pop()!;
      for (const line of lines) {
        if (finished) throw new Error("Unexpected reply data.");
        const record = JSON.parse(line);
        if (typeof record?.text === "string") append(record.text);
        else if (record?.complete === true) finished = true;
        else throw new Error("Unexpected reply data.");
      }
    }
    if (!finished || buffer) throw new Error("Incomplete reply.");
  } catch (error) {
    await reader.cancel().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}
