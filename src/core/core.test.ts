import { describe, expect, it } from "vite-plus/test";

import { CliConfig, resourcesFor, roleForScope } from "./auth";
import {
  ApplyInput,
  NewSignal,
  RecurInput,
  SignalPatch,
  TriageInput,
} from "./schema";
import type { Signal } from "./schema";
import {
  buildBrief,
  isIneffective,
  rankSimilar,
  rootOf,
  similarity,
  tokens,
} from "./signal";

const failedFields = (r: {
  error?: { issues: Array<{ path: Array<PropertyKey> }> };
}): Array<string> =>
  [
    ...new Set((r.error?.issues ?? []).map((i) => String(i.path[0]))),
  ].toSorted();

const signal = (over: Partial<Signal>): Signal => ({
  id: 1,
  summary: "s",
  source: "review",
  sourceUrl: "",
  artifactUrl: "",
  context: "",
  tags: [],
  status: "triage",
  statusNote: "",
  questionUrl: "",
  appliedUrl: "",
  appliedKind: null,
  appliedAt: null,
  createdBy: "agent",
  createdAt: "2026-12-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  recursOf: null,
  recurrences: 0,
  ...over,
});

describe("schemas", () => {
  it("accepts a minimal signal", () => {
    expect(
      NewSignal.safeParse({
        summary: "the retry loop swallowed the timeout",
        source: "review",
      }).success
    ).toBe(true);
  });
  it("allows an empty source URL for a signal you noticed yourself", () => {
    expect(
      NewSignal.safeParse({ summary: "x", source: "self", sourceUrl: "" })
        .success
    ).toBe(true);
  });
  it("rejects a blank summary, an unknown source, bad URLs and bad tags", () => {
    const r = NewSignal.safeParse({
      summary: " ",
      source: "boss",
      sourceUrl: "not a url",
      artifactUrl: "nope",
      tags: ["Repo Y"],
    });
    expect(failedFields(r)).toEqual([
      "artifactUrl",
      "source",
      "sourceUrl",
      "summary",
      "tags",
    ]);
  });
  it("validates only the fields present in a patch", () => {
    expect(SignalPatch.safeParse({ context: "more" }).success).toBe(true);
    expect(failedFields(SignalPatch.safeParse({ summary: "" }))).toEqual([
      "summary",
    ]);
  });
  it("needs a reason to dismiss, but not to accept", () => {
    expect(TriageInput.safeParse({ decision: "accept" }).success).toBe(true);
    expect(
      failedFields(TriageInput.safeParse({ decision: "dismiss", note: " " }))
    ).toEqual(["note"]);
    expect(
      TriageInput.safeParse({ decision: "dismiss", note: "a one-off" }).success
    ).toBe(true);
  });
  it("needs the question that will settle it to defer", () => {
    expect(failedFields(TriageInput.safeParse({ decision: "defer" }))).toEqual([
      "questionUrl",
    ]);
    expect(
      failedFields(
        TriageInput.safeParse({ decision: "defer", questionUrl: "later" })
      )
    ).toEqual(["questionUrl"]);
    expect(
      TriageInput.safeParse({
        decision: "defer",
        questionUrl: "https://brierbook.example/q/7",
      }).success
    ).toBe(true);
  });
  it("needs a URL and a kind to apply", () => {
    expect(failedFields(ApplyInput.safeParse({ url: "x" }))).toEqual([
      "kind",
      "url",
    ]);
    expect(
      ApplyInput.safeParse({
        url: "https://github.com/o/r/pull/1",
        kind: "check",
      }).success
    ).toBe(true);
  });
  it("reads a recurrence id from a string", () => {
    expect(RecurInput.parse({ of: "3" }).of).toBe(3);
    expect(failedFields(RecurInput.safeParse({ of: 0 }))).toEqual(["of"]);
  });
});

describe("rootOf", () => {
  const at = "2026-12-01T00:00:00.000Z";
  it("is the signal itself when it recurs nothing", () => {
    expect(rootOf(5, [])).toBe(5);
  });
  it("follows recurs links to the first signal", () => {
    const edges = [
      { fromId: 3, toId: 2, createdAt: at },
      { fromId: 2, toId: 1, createdAt: at },
    ];
    expect(rootOf(3, edges)).toBe(1);
  });
  it("stops on a cycle", () => {
    const edges = [
      { fromId: 1, toId: 2, createdAt: at },
      { fromId: 2, toId: 1, createdAt: at },
    ];
    expect([1, 2]).toContain(rootOf(1, edges));
  });
});

describe("isIneffective", () => {
  const applied = {
    status: "applied",
    appliedAt: "2026-12-05T00:00:00.000Z",
  } as const;
  it("is true when the miss came back after the fix", () => {
    expect(isIneffective(applied, ["2026-12-06T00:00:00.000Z"])).toBe(true);
  });
  it("is false for recurrences before the fix", () => {
    expect(isIneffective(applied, ["2026-12-04T00:00:00.000Z"])).toBe(false);
  });
  it("is false when not applied", () => {
    expect(
      isIneffective({ status: "accepted", appliedAt: null }, [
        "2026-12-06T00:00:00.000Z",
      ])
    ).toBe(false);
  });
});

describe("buildBrief", () => {
  const now = new Date("2026-12-10T00:00:00.000Z");
  const root = signal({
    id: 1,
    status: "applied",
    appliedAt: "2026-12-02T00:00:00.000Z",
    recurrences: 1,
  });
  const again = signal({
    id: 2,
    recursOf: 1,
    createdAt: "2026-12-08T00:00:00.000Z",
  });
  const waiting = signal({
    id: 3,
    status: "accepted",
    createdAt: "2026-12-03T00:00:00.000Z",
  });
  const older = signal({
    id: 4,
    status: "accepted",
    createdAt: "2026-12-01T00:00:00.000Z",
  });
  const fresh = signal({ id: 5 });
  const unsure = signal({
    id: 6,
    status: "pending",
    questionUrl: "https://brierbook.example/q/7",
  });
  const edges = [{ fromId: 2, toId: 1, createdAt: "2026-12-08T00:00:00.000Z" }];
  const b = buildBrief(
    [root, again, waiting, older, fresh, unsure],
    edges,
    now
  );

  it("shows a fix the miss came back after", () => {
    expect(b.ineffective.map((s) => s.id)).toEqual([1]);
  });
  it("leaves recurrences out of triage (they are sorted on their root)", () => {
    expect(b.triage.map((s) => s.id)).toEqual([5]);
  });
  it("lists signals waiting on a question apart from triage", () => {
    expect(b.pending.map((s) => s.id)).toEqual([6]);
  });
  it("lists accepted signals oldest first", () => {
    expect(b.accepted.map((s) => s.id)).toEqual([4, 3]);
  });
  it("lists roots that recurred within the window", () => {
    expect(b.recurred.map((s) => s.id)).toEqual([1]);
    expect(buildBrief([root, again], edges, now, 1).recurred).toEqual([]);
  });
});

describe("similarity", () => {
  it("uses character bigrams for Japanese and words for English", () => {
    expect(tokens("タイムアウト").has("タイ")).toBe(true);
    expect(tokens("Retry loop").has("retry")).toBe(true);
    expect(
      similarity(
        "タイムアウトを握りつぶす",
        "リトライのループがタイムアウトを握りつぶしていた"
      )
    ).toBeGreaterThan(0.4);
  });
  it("ignores case, spaces and punctuation", () => {
    expect(similarity("Retry, loop!", "retry loop")).toBe(1);
  });
  it("is 0 for empty text", () => {
    expect(similarity("", "abc")).toBe(0);
  });
  it("ranks above the threshold, best first", () => {
    const ranked = rankSimilar("missing timeout in retry", [
      { id: 1, summary: "retry loop has no timeout", tags: [] },
      { id: 2, summary: "README typo", tags: [] },
      { id: 3, summary: "timeout missing in the retry", tags: [] },
    ]);
    expect(ranked.map((r) => r.id)).toEqual([3, 1]);
  });
});

describe("auth", () => {
  it("only a token with the delete scope acts for the human", () => {
    expect(roleForScope("signals delete offline_access")).toBe("human");
    expect(roleForScope("signals offline_access")).toBe("agent");
    expect(roleForScope(undefined)).toBe("agent");
  });

  it("keeps delete out of MCP tokens", () => {
    const { mcp, api } = resourcesFor("https://s.example");
    expect(mcp.identifier).toBe("https://s.example/mcp");
    expect(mcp.allowedScopes).not.toContain("delete");
    expect(api.allowedScopes).toContain("delete");
  });

  it("reads the CLI config file", () => {
    expect(CliConfig.parse({ url: "https://s.example", expiresAt: 1 })).toEqual(
      { url: "https://s.example", expiresAt: 1 }
    );
    expect(CliConfig.safeParse({ expiresAt: "soon" }).success).toBe(false);
  });
});
