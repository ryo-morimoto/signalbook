// The MCP endpoint. Every tool's input comes from the schemas in src/core/schema.ts.
// There is deliberately no tool to delete a signal: that is the human's.
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z } from "zod";

import {
  ApplyInput,
  Brief,
  ListQuery,
  NewSignal,
  RecurInput,
  Signal,
  SignalDetail,
  SignalPatch,
  SimilarQuery,
  TriageInput,
} from "../core/schema";
import type { Author } from "../core/schema";
import {
  applySignal,
  brief,
  createSignal,
  getSignal,
  listSignals,
  recurSignal,
  similarSignals,
  triageSignal,
  updateSignal,
} from "./store";
import type { Result } from "./store";

const INSTRUCTIONS = `signalbook is the user's book of error signals: things they put out (code, docs, writing, research) that came back off the mark. Its purpose is to turn output into quality: catch each signal, act on it, and see whether the same miss comes back.

A signal goes in only if the same miss could happen again. Leave out one-off slips fixed on the spot. Describe the work, never the person ("the retry loop swallowed the timeout", not "I was careless").

When the user mentions feedback, a correction, a mistake, "next time" or "again" (a review comment, a colleague's remark, a reader's reply, a bug found later, a revert):
1. Ask in one line whether to record it, unless they already asked you to.
2. Call similar_signals with the gist. If one reads like the same miss, ask "is this a recurrence of #N?".
3. Call add_signal: summary (what was off, one or two lines), source, sourceUrl (where it was said), artifactUrl (what was off), context (repo, issue, situation). If it recurs, call link_recurrence.
4. Propose how to sort it (accept, or dismiss with a reason: a wrong critique, a one-off) and one place to act on it, strongest first: a check (hook, lint, test, CI) > an instruction (CLAUDE.md, a skill; only for what differs from the default) > a procedure (a checklist). "Be careful" is not a fix; leave the signal accepted until a real one is found.
5. Never act on it silently. Make the change as a commit or PR, and after the user approves, call apply_signal with its URL and kind.

When the user asks for the week's signals, call brief and read "ineffective" first (applied, yet the miss came back: make the fix one step stronger), then triage, accepted and recurred.

For work signals, keep confidential details out of the summary: describe the shape of the miss and leave internal URLs as links only.`;

const text = (value: unknown) => ({
  content: [{ type: "text" as const, text: JSON.stringify(value, null, 2) }],
});

const toolError = (message: string) => ({
  content: [{ type: "text" as const, text: message }],
  isError: true,
});

const notFound = (id: number) => toolError(`signal ${id} not found`);

const reply = <T>(value: T | null, id: number) =>
  value === null ? notFound(id) : { ...text(value), structuredContent: value };

const fromResult = <T>(r: Result<T>) =>
  r.ok ? { ...text(r.value), structuredContent: r.value } : toolError(r.error);

const Id = z.object({ id: z.number().int().positive() });

export const buildServer = (author: Author): McpServer => {
  const server = new McpServer(
    { name: "signalbook", version: "0.1.0" },
    { instructions: INSTRUCTIONS }
  );

  server.registerTool(
    "similar_signals",
    {
      title: "Find similar signals",
      description:
        "Before recording a signal, find earlier signals (the first of each chain) that read like the same miss. Returns matches with a 0..1 score.",
      inputSchema: SimilarQuery,
      annotations: { readOnlyHint: true },
    },
    async ({ q, limit }) => text(await similarSignals(q, limit))
  );

  server.registerTool(
    "add_signal",
    {
      title: "Record a signal",
      description:
        "Record something the user put out that came back off the mark, with where it was said (sourceUrl) and what was off (artifactUrl). Only if the same miss could happen again. Call similar_signals first.",
      inputSchema: NewSignal.omit({ createdBy: true }),
      outputSchema: Signal,
    },
    async (input) => {
      const s = await createSignal(input, author);
      return { ...text(s), structuredContent: s };
    }
  );

  server.registerTool(
    "list_signals",
    {
      title: "List signals",
      description:
        "List signals, newest first. Filter by status (triage, accepted, applied, dismissed), source, tag and since (YYYY-MM-DD).",
      inputSchema: ListQuery,
      annotations: { readOnlyHint: true },
    },
    async (query) => text(await listSignals(query))
  );

  server.registerTool(
    "get_signal",
    {
      title: "Get a signal",
      description:
        "Read one signal with its recurrence chain (oldest first) and its history.",
      inputSchema: Id,
      outputSchema: SignalDetail,
      annotations: { readOnlyHint: true },
    },
    async ({ id }) => reply(await getSignal(id), id)
  );

  server.registerTool(
    "update_signal",
    {
      title: "Edit a signal",
      description:
        "Fix the summary, source, URLs, context or tags, e.g. when the user corrects what you wrote.",
      inputSchema: SignalPatch.extend(Id.shape),
      outputSchema: Signal,
    },
    async ({ id, ...patch }) => reply(await updateSignal(id, patch, author), id)
  );

  server.registerTool(
    "triage_signal",
    {
      title: "Sort a signal",
      description:
        'Record the user\'s decision: "accept" (worth acting on), "dismiss" (not; the note must say why, e.g. a wrong critique or a one-off) or "reset" (back to triage).',
      inputSchema: TriageInput.extend(Id.shape),
      outputSchema: Signal,
    },
    async ({ id, ...input }) => reply(await triageSignal(id, input, author), id)
  );

  server.registerTool(
    "apply_signal",
    {
      title: "Record the fix",
      description:
        'After the user approved a change, record the commit or PR URL that acts on the signal and its kind: "check" (hook, lint, test, CI), "instruction" (CLAUDE.md, a skill) or "procedure" (a checklist). Apply to the first signal of a chain.',
      inputSchema: ApplyInput.extend(Id.shape),
      outputSchema: Signal,
    },
    async ({ id, ...input }) => fromResult(await applySignal(id, input, author))
  );

  server.registerTool(
    "link_recurrence",
    {
      title: "Mark a recurrence",
      description:
        "Record that signal `id` is the same miss as signal `of`. It is linked to the first signal of that chain. If the earlier one was applied, the brief will show the fix as ineffective.",
      inputSchema: RecurInput.extend(Id.shape),
      outputSchema: Signal,
    },
    async ({ id, of }) => fromResult(await recurSignal(id, of, author))
  );

  server.registerTool(
    "brief",
    {
      title: "Weekly brief",
      description:
        "The weekly review: ineffective fixes (read first), signals to sort, accepted signals not yet acted on (oldest first), and signals that recurred in the last `days` days.",
      inputSchema: z.object({
        days: z.number().int().positive().optional(),
      }),
      outputSchema: Brief,
      annotations: { readOnlyHint: true },
    },
    async ({ days }) => {
      const b = await brief(days);
      return { ...text(b), structuredContent: b };
    }
  );

  return server;
};

// Stateless: a new server and transport per request, JSON responses instead of SSE.
export const handleMcp = async (
  request: Request,
  author: Author
): Promise<Response> => {
  const server = buildServer(author);
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  return await transport.handleRequest(request);
};
