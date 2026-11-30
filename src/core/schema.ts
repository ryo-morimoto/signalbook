// The single source of truth for every shape the API reads or returns.
// Types are derived with z.infer; routes, MCP tools and the CLI parse with these schemas.
import { z } from "zod";

export const SOURCES = [
  "review",
  "ci",
  "rework",
  "reader",
  "colleague",
  "self",
  "agent",
] as const;
// triage: received, not yet judged. pending: can't tell yet whether it was off;
// a brierbook question will settle it. accepted: it was off and could happen
// again. applied: acted on. dismissed: it was not off, or not worth acting on.
export const STATUSES = [
  "triage",
  "pending",
  "accepted",
  "applied",
  "dismissed",
] as const;
export const KINDS = ["check", "instruction", "procedure"] as const;

export const Source = z.enum(SOURCES, {
  error: `source must be one of ${SOURCES.join(", ")}`,
});
export type Source = z.infer<typeof Source>;

export const Status = z.enum(STATUSES, {
  error: `status must be one of ${STATUSES.join(", ")}`,
});
export type Status = z.infer<typeof Status>;

// Where a signal was acted on, strongest first: a check (hook, lint, test, CI)
// works even when everyone forgets; an instruction (CLAUDE.md, a skill) only
// when the agent reads it; a procedure (a checklist) only when the human does.
export const Kind = z.enum(KINDS, {
  error: `kind must be one of ${KINDS.join(", ")}`,
});
export type Kind = z.infer<typeof Kind>;

export const Author = z.enum(["agent", "human"], {
  error: 'createdBy must be "agent" or "human"',
});
export type Author = z.infer<typeof Author>;

const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const TAG = /^[a-z0-9][a-z0-9:._\-/]*$/u;

const isValidDate = (s: string): boolean => {
  if (!DATE.test(s)) {
    return false;
  }
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
};

// What was said or seen to be off, in one or two lines. A claim, not a verdict:
// whether it really was off is decided at triage. Describe the work, not the person.
const Summary = z
  .string({ error: "summary is required" })
  .trim()
  .min(1, "summary is required")
  .max(500, "summary must be at most 500 characters");

// Markdown: where it happened, what work it is tied to.
const Context = z
  .string()
  .max(10_000, "context must be at most 10000 characters");

const Url = z.string().refine((u) => URL.canParse(u), {
  error: (issue) => `not a URL: ${String(issue.input)}`,
});

// Empty is allowed: a signal you noticed yourself may have no URL.
const OptionalUrl = z.string().refine((u) => u === "" || URL.canParse(u), {
  error: (issue) => `not a URL: ${String(issue.input)}`,
});

// Lowercase words, e.g. "repo:signalbook", "topic:error-handling".
const Tags = z.array(
  z.string().regex(TAG, {
    error: (issue) =>
      `tags are lowercase words like "repo:signalbook": ${String(issue.input)}`,
  })
);

const Id = z.coerce
  .number({ error: "id must be a number" })
  .int("id must be an integer")
  .positive("id must be positive");

export const NewSignal = z.object({
  summary: Summary,
  source: Source,
  sourceUrl: OptionalUrl.optional(),
  artifactUrl: OptionalUrl.optional(),
  context: Context.optional(),
  tags: Tags.optional(),
  createdBy: Author.optional(),
});
export type NewSignal = z.infer<typeof NewSignal>;

// Status, application and recurrence have their own endpoints.
export const SignalPatch = z.object({
  summary: Summary.optional(),
  source: Source.optional(),
  sourceUrl: OptionalUrl.optional(),
  artifactUrl: OptionalUrl.optional(),
  context: Context.optional(),
  tags: Tags.optional(),
});
export type SignalPatch = z.infer<typeof SignalPatch>;

// Triage decides whether the signal was really off.
// accept: it was off, and the same miss could happen again.
// dismiss: it was not off (a wrong critique), or a one-off; needs a reason.
// defer: can't tell yet; needs the brierbook question that will settle it
// (the critique treated as a prediction, checked later).
// reset: back to triage.
export const DECISIONS = ["accept", "dismiss", "defer", "reset"] as const;

export const TriageInput = z
  .object({
    decision: z.enum(DECISIONS, {
      error: `decision must be one of ${DECISIONS.join(", ")}`,
    }),
    note: z.string().trim().default(""),
    questionUrl: OptionalUrl.default(""),
  })
  .refine((t) => t.decision !== "dismiss" || t.note !== "", {
    error: "say why the signal is dismissed",
    path: ["note"],
  })
  .refine((t) => t.decision !== "defer" || t.questionUrl !== "", {
    error: "link the brierbook question that will settle it",
    path: ["questionUrl"],
  });
export type TriageInput = z.infer<typeof TriageInput>;

// Acting on a signal needs the commit or PR that did it, and how strong it is.
export const ApplyInput = z.object({
  url: Url,
  kind: Kind,
  note: z.string().trim().default(""),
});
export type ApplyInput = z.infer<typeof ApplyInput>;

// "This signal is the same miss as signal `of`." Stored against the root of `of`'s chain.
export const RecurInput = z.object({ of: Id });
export type RecurInput = z.infer<typeof RecurInput>;

const emptyToUndefined = (v: unknown) => (v === "" ? undefined : v);

export const ListQuery = z.object({
  status: z.preprocess(emptyToUndefined, Status.optional()),
  source: z.preprocess(emptyToUndefined, Source.optional()),
  tag: z.string().optional(),
  since: z.preprocess(
    emptyToUndefined,
    z
      .string()
      .refine(isValidDate, "since must be a date in YYYY-MM-DD")
      .optional()
  ),
  limit: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number({ error: "limit must be a number" }).optional()
  ),
});
export type ListQuery = z.infer<typeof ListQuery>;

export const SimilarQuery = z.object({
  q: z.string({ error: "q is required" }).trim().min(1, "q is required"),
  limit: z.preprocess(
    (v) => (v === undefined || v === "" ? undefined : Number(v)),
    z.number({ error: "limit must be a number" }).optional()
  ),
});
export type SimilarQuery = z.infer<typeof SimilarQuery>;

// What the API returns for a signal. Timestamps are ISO strings.
export const Signal = z.object({
  id: z.number().int(),
  summary: z.string(),
  source: Source,
  sourceUrl: z.string(),
  artifactUrl: z.string(),
  context: z.string(),
  tags: z.array(z.string()),
  status: Status,
  statusNote: z.string(),
  // The brierbook question that will settle a pending signal.
  questionUrl: z.string(),
  appliedUrl: z.string(),
  appliedKind: Kind.nullable(),
  appliedAt: z.string().nullable(),
  createdBy: Author,
  createdAt: z.string(),
  updatedAt: z.string(),
  // The root this signal recurs, or null when it is a root itself.
  recursOf: z.number().int().nullable(),
  // For a root: how many later signals were the same miss.
  recurrences: z.number().int(),
});
export type Signal = z.infer<typeof Signal>;

export const Event = z.object({
  id: z.number().int(),
  signalId: z.number().int(),
  actor: Author,
  action: z.string(),
  change: z.record(z.string(), z.json()),
  at: z.string(),
});
export type Event = z.infer<typeof Event>;

export const SignalDetail = Signal.extend({
  // The root and every signal in the chain, oldest first (includes this one).
  chain: z.array(Signal),
  events: z.array(Event),
});
export type SignalDetail = z.infer<typeof SignalDetail>;

export const Similar = Signal.extend({ score: z.number() });
export type Similar = z.infer<typeof Similar>;

// The weekly review: what to read, in the order to read it.
export const Brief = z.object({
  // Applied, then the same miss came back after it was applied. Read these first.
  ineffective: z.array(Signal),
  // Written but not yet sorted.
  triage: z.array(Signal),
  // Can't tell yet; waiting on a brierbook question, oldest first.
  pending: z.array(Signal),
  // Accepted but not yet acted on, oldest first.
  accepted: z.array(Signal),
  // Roots that recurred in the last `days` days, most recurrences first.
  recurred: z.array(Signal),
  days: z.number().int(),
});
export type Brief = z.infer<typeof Brief>;

export const Link = z.object({
  id: z.number().int(),
  fromId: z.number().int(),
  toId: z.number().int(),
  kind: z.literal("recurs"),
  createdAt: z.string(),
});
export type Link = z.infer<typeof Link>;

export const Export = z.object({
  exportedAt: z.string(),
  signals: z.array(Signal),
  links: z.array(Link),
  events: z.array(Event),
});
export type Export = z.infer<typeof Export>;

export const ApiError = z.object({
  error: z.string(),
  fields: z.record(z.string(), z.string()).optional(),
});
export type ApiError = z.infer<typeof ApiError>;

// The web edit form sends tags as one space- or comma-separated string.
const splitWords = (s: string): Array<string> =>
  s
    .split(/[\s,]+/u)
    .map((w) => w.trim())
    .filter((w) => w.length > 0);

export const SignalForm = z.object({
  summary: Summary,
  source: Source,
  sourceUrl: OptionalUrl,
  artifactUrl: OptionalUrl,
  context: Context,
  tags: z.string().transform(splitWords).pipe(Tags),
});
export type SignalForm = z.input<typeof SignalForm>;

export const IdInput = z.object({ id: Id });
