// Data access shared by the REST routes, the MCP endpoint and the pages.
// Inputs arrive already parsed with the schemas in src/core/schema.
// At personal scale the whole book fits in memory, so recurrence and the brief
// are computed from all rows rather than stored.
import { events, links, signals } from "@schema";
import { and, db, desc, eq, gte, inArray, like, or } from "void/db";
import { z } from "zod";

import type {
  ApplyInput,
  Author,
  Brief,
  Event,
  Export,
  Link,
  ListQuery,
  NewSignal,
  Signal,
  SignalDetail,
  SignalPatch,
  Similar,
  TriageInput,
} from "../core/schema";
import { buildBrief, rankSimilar, rootOf } from "../core/signal";

type Row = typeof signals.$inferSelect;
type LinkRow = typeof links.$inferSelect;

const StringList = z.array(z.string());
const Change = z.record(z.string(), z.json());
type Change = z.infer<typeof Change>;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; status: 404 | 409; error: string };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const missing = (id: number): Result<never> => ({
  ok: false,
  status: 404,
  error: `signal ${id} not found`,
});
const conflict = (error: string): Result<never> => ({
  ok: false,
  status: 409,
  error,
});

const now = () => new Date().toISOString();

const allLinks = async (): Promise<Array<LinkRow>> =>
  await db.select().from(links);

const toSignal = (r: Row, edges: Array<LinkRow>): Signal => {
  const recursOf = edges.find((e) => e.fromId === r.id)?.toId ?? null;
  return {
    ...r,
    tags: StringList.parse(JSON.parse(r.tags)),
    recursOf,
    recurrences: edges.filter((e) => e.toId === r.id).length,
  };
};

const toEvent = (r: typeof events.$inferSelect): Event => ({
  ...r,
  change: Change.parse(JSON.parse(r.change)),
});

const record = async (
  signalId: number,
  actor: Author,
  action: string,
  change: Change = {}
): Promise<void> => {
  await db
    .insert(events)
    .values({ signalId, actor, action, change: JSON.stringify(change) });
};

const rowOf = async (id: number): Promise<Row | undefined> => {
  const [r] = await db.select().from(signals).where(eq(signals.id, id));
  return r;
};

const signalOf = async (id: number): Promise<Signal | null> => {
  const r = await rowOf(id);
  return r === undefined ? null : toSignal(r, await allLinks());
};

export const listSignals = async (
  f: ListQuery = {}
): Promise<Array<Signal>> => {
  const conds = [];
  if (f.status !== undefined) {
    conds.push(eq(signals.status, f.status));
  }
  if (f.source !== undefined) {
    conds.push(eq(signals.source, f.source));
  }
  if (f.tag !== undefined && f.tag !== "") {
    conds.push(like(signals.tags, `%${JSON.stringify(f.tag)}%`));
  }
  if (f.since !== undefined) {
    conds.push(gte(signals.createdAt, f.since));
  }
  const rows = await db
    .select()
    .from(signals)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(desc(signals.id))
    .limit(Math.min(f.limit ?? 100, 1000));
  const edges = await allLinks();
  return rows.map((r) => toSignal(r, edges));
};

export const getSignal = async (id: number): Promise<SignalDetail | null> => {
  const r = await rowOf(id);
  if (r === undefined) {
    return null;
  }
  const edges = await allLinks();
  const root = rootOf(id, edges);
  const members = [
    root,
    ...edges.filter((e) => e.toId === root).map((e) => e.fromId),
  ];
  const chainRows = await db
    .select()
    .from(signals)
    .where(inArray(signals.id, members));
  const history = await db
    .select()
    .from(events)
    .where(eq(events.signalId, id))
    .orderBy(events.id);
  return {
    ...toSignal(r, edges),
    chain: chainRows
      .map((c) => toSignal(c, edges))
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    events: history.map(toEvent),
  };
};

export const createSignal = async (
  input: NewSignal,
  author: Author
): Promise<Signal> => {
  const [r] = await db
    .insert(signals)
    .values({
      summary: input.summary,
      source: input.source,
      sourceUrl: input.sourceUrl ?? "",
      artifactUrl: input.artifactUrl ?? "",
      context: input.context ?? "",
      tags: JSON.stringify(input.tags ?? []),
      createdBy: author,
    })
    .returning();
  await record(r.id, author, "create");
  return toSignal(r, []);
};

export const updateSignal = async (
  id: number,
  patch: SignalPatch,
  actor: Author
): Promise<Signal | null> => {
  const before = await rowOf(id);
  if (before === undefined) {
    return null;
  }
  const set: Partial<typeof signals.$inferInsert> = { updatedAt: now() };
  const change: Change = {};
  const fields = [
    "summary",
    "source",
    "sourceUrl",
    "artifactUrl",
    "context",
  ] as const;
  for (const k of fields) {
    const v = patch[k];
    if (v !== undefined && v !== before[k]) {
      Object.assign(set, { [k]: v });
      change[k] = { from: before[k], to: v };
    }
  }
  if (patch.tags !== undefined) {
    const tags = JSON.stringify(patch.tags);
    if (tags !== before.tags) {
      set.tags = tags;
      change.tags = {
        from: StringList.parse(JSON.parse(before.tags)),
        to: patch.tags,
      };
    }
  }
  if (Object.keys(change).length > 0) {
    await db.update(signals).set(set).where(eq(signals.id, id));
    await record(id, actor, "edit", change);
  }
  return await signalOf(id);
};

const STATUS_OF = {
  accept: "accepted",
  dismiss: "dismissed",
  defer: "pending",
  reset: "triage",
} as const;

export const triageSignal = async (
  id: number,
  input: TriageInput,
  actor: Author
): Promise<Signal | null> => {
  const before = await rowOf(id);
  if (before === undefined) {
    return null;
  }
  const status = STATUS_OF[input.decision];
  // The question link stays after the signal is settled: it shows how it was decided.
  const questionUrl =
    input.decision === "defer" ? input.questionUrl : before.questionUrl;
  await db
    .update(signals)
    .set({ status, statusNote: input.note, questionUrl, updatedAt: now() })
    .where(eq(signals.id, id));
  const change: Change = {
    status: { from: before.status, to: status },
    note: input.note,
  };
  if (input.decision === "defer") {
    change.questionUrl = questionUrl;
  }
  await record(id, actor, input.decision, change);
  return await signalOf(id);
};

// Acting on a signal: the commit or PR that did it, and how strong it is.
// Only the root of a chain is applied; the later signals are the same miss.
export const applySignal = async (
  id: number,
  input: ApplyInput,
  actor: Author
): Promise<Result<Signal>> => {
  const before = await rowOf(id);
  if (before === undefined) {
    return missing(id);
  }
  const root = rootOf(id, await allLinks());
  if (root !== id) {
    return conflict(
      `signal ${id} recurs #${root}; apply the fix to #${root} instead`
    );
  }
  const t = now();
  await db
    .update(signals)
    .set({
      status: "applied",
      statusNote: input.note,
      appliedUrl: input.url,
      appliedKind: input.kind,
      appliedAt: t,
      updatedAt: t,
    })
    .where(eq(signals.id, id));
  await record(id, actor, "apply", {
    status: { from: before.status, to: "applied" },
    url: input.url,
    kind: input.kind,
    note: input.note,
  });
  const s = await signalOf(id);
  return s === null ? missing(id) : ok(s);
};

// "id is the same miss as `of`": link id to the root of `of`'s chain.
// If id had its own recurrences, they move to the new root.
export const recurSignal = async (
  id: number,
  of: number,
  actor: Author
): Promise<Result<Signal>> => {
  if ((await rowOf(id)) === undefined) {
    return missing(id);
  }
  if ((await rowOf(of)) === undefined) {
    return missing(of);
  }
  const edges = await allLinks();
  const root = rootOf(of, edges);
  if (rootOf(id, edges) === root) {
    return conflict(`signal ${id} is already in the chain of #${root}`);
  }
  await db.update(links).set({ toId: root }).where(eq(links.toId, id));
  await db.insert(links).values({ fromId: id, toId: root, kind: "recurs" });
  await record(id, actor, "recur", { of: root });
  await record(root, actor, "recurred", { by: id });
  const s = await signalOf(id);
  return s === null ? missing(id) : ok(s);
};

export const deleteSignal = async (id: number): Promise<boolean> => {
  const r = await db
    .delete(signals)
    .where(eq(signals.id, id))
    .returning({ id: signals.id });
  if (r.length === 0) {
    return false;
  }
  await db.delete(links).where(or(eq(links.fromId, id), eq(links.toId, id)));
  await db.delete(events).where(eq(events.signalId, id));
  return true;
};

const everything = async (): Promise<{
  all: Array<Signal>;
  edges: Array<LinkRow>;
}> => {
  const [rows, edges] = await Promise.all([
    db.select().from(signals).orderBy(signals.id),
    allLinks(),
  ]);
  return { all: rows.map((r) => toSignal(r, edges)), edges };
};

// Roots only: a new signal is compared with the first signal of each chain.
export const similarSignals = async (
  q: string,
  limit = 5
): Promise<Array<Similar>> => {
  const { all } = await everything();
  return rankSimilar(
    q,
    all.filter((s) => s.recursOf === null),
    limit
  );
};

export const brief = async (days = 7): Promise<Brief> => {
  const { all, edges } = await everything();
  return buildBrief(all, edges, new Date(), days);
};

export const exportAll = async (): Promise<Export> => {
  const { all, edges } = await everything();
  const history = await db.select().from(events).orderBy(events.id);
  const outLinks: Array<Link> = edges.map((e) => ({ ...e, kind: "recurs" }));
  return {
    exportedAt: now(),
    signals: all,
    links: outLinks,
    events: history.map(toEvent),
  };
};
