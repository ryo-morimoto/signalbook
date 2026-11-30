import { sql } from "void/db";
import { integer, sqliteTable, text } from "void/schema-d1";

const nowIso = sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`;

// One row per signal: a claim or sign that something you put out was off.
// Whether it really was is decided at triage.
// tags is a JSON array stored as text.
export const signals = sqliteTable("signals", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  summary: text("summary").notNull(),
  source: text("source", {
    enum: ["review", "ci", "rework", "reader", "colleague", "self", "agent"],
  }).notNull(),
  sourceUrl: text("source_url").notNull().default(""),
  artifactUrl: text("artifact_url").notNull().default(""),
  context: text("context").notNull().default(""),
  tags: text("tags").notNull().default("[]"),
  status: text("status", {
    enum: ["triage", "pending", "accepted", "applied", "dismissed"],
  })
    .notNull()
    .default("triage"),
  statusNote: text("status_note").notNull().default(""),
  questionUrl: text("question_url").notNull().default(""),
  appliedUrl: text("applied_url").notNull().default(""),
  appliedKind: text("applied_kind", {
    enum: ["check", "instruction", "procedure"],
  }),
  appliedAt: text("applied_at"),
  createdBy: text("created_by", { enum: ["agent", "human"] })
    .notNull()
    .default("agent"),
  createdAt: text("created_at").notNull().default(nowIso),
  updatedAt: text("updated_at").notNull().default(nowIso),
});

// "fromId recurs toId": the newer signal is the same miss as the older one.
// toId is always the first signal of its chain (the root), so a root's
// recurrence count is the number of links pointing at it.
export const links = sqliteTable("links", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromId: integer("from_id").notNull(),
  toId: integer("to_id").notNull(),
  kind: text("kind", { enum: ["recurs"] })
    .notNull()
    .default("recurs"),
  createdAt: text("created_at").notNull().default(nowIso),
});

// Append-only history of every change, so the human can see and trust edits.
export const events = sqliteTable("events", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  signalId: integer("signal_id").notNull(),
  actor: text("actor", { enum: ["agent", "human"] }).notNull(),
  action: text("action").notNull(),
  change: text("change").notNull().default("{}"),
  at: text("at").notNull().default(nowIso),
});
