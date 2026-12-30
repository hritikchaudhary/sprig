"use client";
import { useEffect, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { chatMediaType, readChatReply } from "@/lib/chat-stream";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Field";
import { ScheduleProposal } from "./ScheduleProposal";
import type { Plant, Species } from "@/db/schema";
import { X } from "lucide-react";
import { PlantPhoto } from "./PlantPhoto";

type Turn = { question: string; answer: string; complete: boolean };
type Conversation = { draft: string; turns: Turn[] };
// Memory only. Keys are scoped by owner as well as plant and the document is
// discarded on sign-out. Never store drafts in browser storage or the SW.
const conversations = new Map<string, Conversation>();
if (typeof window !== "undefined") window.addEventListener("pagehide", () => conversations.clear());

export function PlantChat({
  plant,
  species,
  onClose,
  restoreFocus,
}: {
  restoreFocus: () => void;
  plant: Plant;
  species: Species | null;
  onClose: () => void;
}) {
  const key = JSON.stringify([plant.userId, plant.id]);
  const [state, setState] = useState<Conversation>(() => conversations.get(key) ?? { draft: "", turns: [] });
  const [streaming, setStreaming] = useState(false);
  const [error, setError] = useState("");
  const [jump, setJump] = useState(false);
  const scroll = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const controller = useRef<AbortController | null>(null);
  const follow = useRef(true);
  const { turns, draft } = state;
  const last = turns.at(-1);
  useEffect(() => {
    conversations.set(key, state);
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [key, state]);
  useEffect(
    () => () => {
      controller.current?.abort();
      controller.current = null;
    },
    [],
  );

  async function send(retry = false) {
    const question = retry ? last?.question : draft.trim();
    if (!question || controller.current) return;
    const previous = retry ? turns.slice(0, -1) : turns;
    const complete = previous.filter((t) => t.complete);
    const messages = complete.slice(-24).flatMap((t) => [
      { role: "user", content: t.question },
      { role: "assistant", content: t.answer },
    ]);
    while (messages.length && messages.reduce((n, m) => n + m.content.length, question.length) > 50000)
      messages.splice(0, 2);
    messages.push({ role: "user", content: question });
    const active = new AbortController();
    controller.current = active;
    follow.current = true;
    setJump(false);
    setError("");
    setStreaming(true);
    setState((s) => ({
      draft: retry ? s.draft : "",
      turns: [...previous, { question, answer: "", complete: false }],
    }));
    let answer = "";
    function update(done: boolean) {
      const text = answer;
      if (controller.current === active)
        setState((s) => ({
          ...s,
          turns: [...previous, { question: question!, answer: text, complete: done }],
        }));
    }
    try {
      const response = await fetch(`/plants/${plant.id}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: chatMediaType },
        body: JSON.stringify({ messages }),
        signal: active.signal,
        cache: "no-store",
      });
      if (
        !response.ok ||
        !response.body ||
        !response.headers.get("content-type")?.startsWith(chatMediaType)
      ) {
        if (controller.current === active)
          setError(
            response.status === 401
              ? "Sign in again to chat."
              : response.status === 403
                ? "Chat is unavailable. Check AI settings."
                : "Could not get a reply. Check the provider and retry.",
          );
        return;
      }
      await readChatReply(response.body, (delta) => {
        if (active.signal.aborted) return;
        answer += delta;
        update(false);
      });
      if (!answer.trim() || active.signal.aborted) throw Error();
      update(true);
    } catch {
      if (controller.current === active)
        setError(
          active.signal.aborted ? "Reply stopped." : "Reply interrupted. Check your connection and retry.",
        );
    } finally {
      if (controller.current === active) {
        controller.current = null;
        setStreaming(false);
      }
    }
  }

  function close() {
    controller.current?.abort();
    controller.current = null;
    onClose();
  }

  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className="dialog-veil"
          onClick={(event) => {
            // Radix defers its outside-pointer listener on mount. Also
            // handle a completed backdrop click during that first turn.
            if (event.target === event.currentTarget && event.button === 0 && !event.ctrlKey) close();
          }}
        />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            input.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            restoreFocus();
          }}
          className="journal-dialog plant-chat"
        >
          <div className="dialog-title">
            <Dialog.Title>
              Ask Sprig
              <span className={turns.length ? "meta ellipsis font-sans tracking-normal mt-1" : "sr-only"}>
                {" "}
                about {plant.nickname}
              </span>
            </Dialog.Title>
            <Dialog.Close asChild>
              <button type="button" className="icon dialog-close" aria-label="Close chat">
                <X size={20} />
              </button>
            </Dialog.Close>
          </div>
          <div className="dialog-body chat-body">
            <div
              className="chat-transcript"
              ref={scroll}
              tabIndex={0}
              role="region"
              aria-label="Conversation"
              onScroll={(e) => {
                const el = e.currentTarget;
                follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                setJump(!follow.current);
              }}
            >
              <div className="row taskcontext">
                <PlantPhoto plant={plant} />
                <div className="min">
                  <p
                    className="title ellipsis"
                    title={[plant.nickname, species?.canonicalName || species?.commonName]
                      .filter(Boolean)
                      .join(" · ")}
                  >
                    {plant.nickname}
                  </p>
                  <Dialog.Description className="meta">
                    Sending shares this chat, plant details, care, notes and up to three recent photos with
                    your AI provider. Verify advice.
                    {turns.length > 0 && " Closing stops a reply and keeps your draft here."}
                  </Dialog.Description>
                </div>
              </div>
              {turns.length === 0 && <p className="mt-3">What would you like to know about this plant?</p>}
              {turns.map((turn, index) => (
                <div key={index} className="mt-4">
                  <p className="bubble user whitespace-pre-wrap">{turn.question}</p>
                  {turn.answer && (
                    <div className="bubble space-y-2 leading-relaxed [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_pre]:overflow-auto [&_table]:block [&_table]:overflow-auto">
                      <ReactMarkdown
                        remarkPlugins={[remarkGfm]}
                        components={{
                          img: () => null,
                          a: ({ href, children }) =>
                            href?.startsWith("https://") ? (
                              <a className="underline" href={href} target="_blank" rel="noreferrer noopener">
                                {children}
                              </a>
                            ) : (
                              <span>{children}</span>
                            ),
                        }}
                      >
                        {turn.answer}
                      </ReactMarkdown>
                    </div>
                  )}
                  {!turn.complete && (!streaming || index !== turns.length - 1) && (
                    <p className="text-(--color-ink-muted)">Incomplete reply</p>
                  )}
                  {turn.complete && index === turns.length - 1 && (
                    <ScheduleProposal key={turn.answer} plantId={plant.id} answer={turn.answer} />
                  )}
                </div>
              ))}
            </div>
            <form
              className="chat-compose"
              onSubmit={(e) => {
                e.preventDefault();
                void send();
              }}
            >
              {!turns.length && (
                <div className="row flex-wrap prompts">
                  {["When is care due?", "Latest note"].map((label) => (
                    <button
                      key={label}
                      className="pill"
                      type="button"
                      disabled={!!draft.trim()}
                      onClick={() => {
                        setState((old) => ({
                          ...old,
                          draft: label === "Latest note" ? "What does my latest note say?" : label,
                        }));
                        input.current?.focus();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <div className="row flex-wrap chat-status">
                <p className="text-sm empty:hidden" role="status">
                  {error || (streaming ? "Receiving reply…" : last?.complete ? "Reply complete." : "")}
                </p>
                {jump && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      follow.current = true;
                      setJump(false);
                      if (scroll.current) {
                        scroll.current.scrollTop = scroll.current.scrollHeight;
                        scroll.current.focus({ preventScroll: true });
                      }
                    }}
                  >
                    Jump to latest
                  </Button>
                )}
                {last && !last.complete && !streaming && (
                  <Button size="sm" type="button" variant="secondary" onClick={() => send(true)}>
                    Retry reply
                  </Button>
                )}
              </div>
              <div className="row chat-input">
                <Textarea
                  ref={input}
                  rows={1}
                  maxLength={4000}
                  aria-label="Message"
                  placeholder="Ask about this plant…"
                  value={draft}
                  className="min-h-12 max-h-[20dvh] resize-none"
                  onChange={(e) => {
                    const draft = e.target.value;
                    setState((s) => ({ ...s, draft }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.keyCode !== 229) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                />
                {streaming ? (
                  <Button
                    key="stop"
                    type="button"
                    variant="secondary"
                    onClick={() => controller.current?.abort()}
                  >
                    Stop
                  </Button>
                ) : (
                  <Button key="send" type="submit" aria-label="Send message" disabled={!draft.trim()}>
                    Send
                  </Button>
                )}
              </div>
            </form>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
