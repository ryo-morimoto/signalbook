// Pure rules for signals: recurrence chains, the weekly brief and similarity.
// Nothing here reads the database or the clock; callers pass rows and "now".
// Shapes and validation live in ./schema.
import type { Brief, Link, Signal } from "./schema";

export type Edge = Pick<Link, "fromId" | "toId" | "createdAt">;

// Follow "recurs" links to the first signal of the chain. Stops on a cycle.
export const rootOf = (id: number, edges: Array<Edge>): number => {
  const next = new Map(edges.map((e) => [e.fromId, e.toId]));
  const seen = new Set<number>([id]);
  let current = id;
  for (;;) {
    const to = next.get(current);
    if (to === undefined || seen.has(to)) {
      return current;
    }
    seen.add(to);
    current = to;
  }
};

// An applied signal whose miss came back after it was applied: the fix did not work.
// Applying it again (a stronger fix) moves appliedAt and clears this.
export const isIneffective = (
  s: Pick<Signal, "status" | "appliedAt">,
  recurrencesAt: Array<string>
): boolean =>
  s.status === "applied" &&
  s.appliedAt !== null &&
  recurrencesAt.some((at) => at > (s.appliedAt ?? ""));

const DAY_MS = 86_400_000;

export const buildBrief = (
  all: Array<Signal>,
  edges: Array<Edge>,
  now: Date,
  days = 7
): Brief => {
  const since = new Date(now.getTime() - days * DAY_MS).toISOString();
  const incoming = new Map<number, Array<string>>();
  for (const e of edges) {
    incoming.set(e.toId, [...(incoming.get(e.toId) ?? []), e.createdAt]);
  }
  const roots = all.filter((s) => s.recursOf === null);
  const recentCount = (s: Signal): number =>
    (incoming.get(s.id) ?? []).filter((at) => at >= since).length;
  return {
    ineffective: roots.filter((s) =>
      isIneffective(s, incoming.get(s.id) ?? [])
    ),
    triage: all
      .filter((s) => s.status === "triage" && s.recursOf === null)
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    pending: roots
      .filter((s) => s.status === "pending")
      .toSorted((a, b) => a.updatedAt.localeCompare(b.updatedAt)),
    accepted: roots
      .filter((s) => s.status === "accepted")
      .toSorted((a, b) => a.createdAt.localeCompare(b.createdAt)),
    recurred: roots
      .filter((s) => recentCount(s) > 0)
      .toSorted((a, b) => recentCount(b) - recentCount(a)),
    days,
  };
};

// Tokens for comparing summaries: words for alphabetic text, character bigrams
// for Japanese and Chinese (which have no spaces between words).
const graphemes = new Intl.Segmenter("ja", { granularity: "grapheme" });
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]+/gu;

export const tokens = (s: string): Set<string> => {
  const out = new Set<string>();
  const text = s.toLowerCase();
  for (const run of text.match(CJK) ?? []) {
    const chars = Array.from(graphemes.segment(run), (g) => g.segment);
    if (chars.length === 1) {
      out.add(run);
    }
    for (let i = 0; i + 1 < chars.length; i += 1) {
      out.add(`${chars[i]}${chars[i + 1]}`);
    }
  }
  for (const word of text.replaceAll(CJK, " ").split(/[^\p{L}\p{N}]+/u)) {
    if (word !== "") {
      out.add(word);
    }
  }
  return out;
};

// Dice coefficient of the token sets, 0..1.
export const similarity = (a: string, b: string): number => {
  const x = tokens(a);
  const y = tokens(b);
  if (x.size === 0 || y.size === 0) {
    return 0;
  }
  let shared = 0;
  for (const g of x) {
    if (y.has(g)) {
      shared += 1;
    }
  }
  return (2 * shared) / (x.size + y.size);
};

// Below this, two summaries are treated as unrelated.
export const SIMILAR_THRESHOLD = 0.2;

export const rankSimilar = <T extends Pick<Signal, "summary" | "tags">>(
  query: string,
  candidates: Array<T>,
  limit = 5
): Array<T & { score: number }> =>
  candidates
    .flatMap((c) => {
      const score = similarity(query, `${c.summary} ${c.tags.join(" ")}`);
      return score >= SIMILAR_THRESHOLD ? [{ ...c, score }] : [];
    })
    .toSorted((a, b) => b.score - a.score)
    .slice(0, limit);
