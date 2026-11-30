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

const INSTRUCTIONS = `signalbook is the user's book of feedback signals: claims or signs that something they put out (code, docs, writing, research) was off. A review comment, a colleague's remark, a reader's reply, a failing check, a later fix or revert, a doubt the user had. A signal is a claim, not a verdict: whether it really was off is decided at triage. Its purpose is to turn output into quality: catch each signal, judge it, act on the real ones, and see whether the same miss comes back.

Describe the work, never the person ("the review says the retry loop swallows the timeout", not "I was careless"). For work signals, keep confidential details out of the summary: describe the shape and leave internal URLs as links only.

When the user mentions feedback, a critique, a correction, a mistake, "next time" or "again":
1. Ask in one line whether to record it, unless they already asked you to.
2. Call similar_signals with the gist. If one reads like the same miss, ask "is this a recurrence of #N?".
3. Call add_signal: summary (what was said or seen to be off, one or two lines), source, sourceUrl (where it was said), artifactUrl (what it is about), context. If it recurs, call link_recurrence; a recurrence takes the judgment and fix of the first signal of its chain, so do not judge it on its own.
4. Help the user judge it (triage_signal):
   - accept: it was off, and the same miss could happen again.
   - dismiss, with the reason: it was not off (a wrong critique), or a one-off fixed on the spot.
   - defer: nobody can tell yet. Treat the critique as a prediction: create a question in brierbook ("Will <the claimed consequence> happen by <date>?", tagged "critic:<who>" and "signal:<id>") and defer with its URL. When the question resolves, accept or dismiss accordingly.
5. For an accepted signal, propose one fix, strongest first: a check (hook, lint, test, CI) > an instruction (CLAUDE.md, a skill; only for what differs from the default) > a procedure (a checklist). "Be careful" is not a fix; leave it accepted until a real one is found.
6. Never act silently. Make the change as a commit or PR, and after the user approves, call apply_signal with its URL and kind.

When the user asks for the week's signals, call brief and read "ineffective" first (applied, yet the miss came back: make the fix one step stronger), then triage, pending (check each linked question), accepted and recurred.`;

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
        "Before recording a signal, find earlier signals (the first of each chain) that read like the same claim. Returns matches with a 0..1 score.",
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
        "Record a claim or sign that something the user put out was off (a review comment, a remark, a reader's reply, a failing check, a later fix), with where it was said (sourceUrl) and what it is about (artifactUrl). It is not a verdict; triage decides. Call similar_signals first.",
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
        "List signals, newest first. Filter by status (triage, pending, accepted, applied, dismissed), source, tag and since (YYYY-MM-DD).",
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
      title: "Judge a signal",
      description:
        'Record the user\'s judgment: "accept" (it was off and could happen again), "dismiss" (it was not off, or a one-off; the note must say why), "defer" (can\'t tell yet; questionUrl must link the brierbook question that will settle it) or "reset" (back to triage).',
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
        "The weekly review: ineffective fixes (read first), signals to judge, pending signals waiting on a brierbook question, accepted signals not yet acted on (oldest first), and signals that recurred in the last `days` days.",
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
