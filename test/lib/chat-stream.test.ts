import { expect, it } from "vitest";
import { readChatReply } from "@/lib/chat-stream";

function bytes(source: string) {
  // Include a network boundary inside every multibyte code point and record.
  return new ReadableStream<Uint8Array>({
    start(controller) {
      for (const byte of new TextEncoder().encode(source)) controller.enqueue(Uint8Array.of(byte));
      controller.close();
    },
  });
}

const text = 'First leaf 🌱\n{"complete":true}\n';
const message = JSON.stringify({ text }) + "\n";
const finish = '{"complete":true}\n';
it("preserves exact chat text across chunks and separates provider content from stream control", async () => {
  const answer: string[] = [];
  await readChatReply(bytes(message + JSON.stringify({ text: "Second leaf" }) + "\n" + finish), (delta) =>
    answer.push(delta),
  );
  expect(answer).toEqual([text, "Second leaf"]);
});

it.each(["", '{"complete":true}', '{"complete":false}\n', "error\n", finish + message])(
  "rejects an incomplete or malformed end to a reply (%#)",
  async (end) => {
    const answer: string[] = [];
    await expect(readChatReply(bytes(message + end), (delta) => answer.push(delta))).rejects.toThrow();
    expect(answer).toEqual([text]);
  },
);
