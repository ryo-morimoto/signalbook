import { Form, Link, action, useForm } from "@void/react";
import { useState } from "react";

import { KINDS, SOURCES } from "../../src/core/schema";
import type { Kind } from "../../src/core/schema";
import { Judge } from "../../src/web/judge";
import { Shell } from "../../src/web/shell";
import type { Props } from "./[id].server";

const Apply = ({ id }: { id: string }) => {
  const [url, setUrl] = useState("");
  const [kind, setKind] = useState<Kind>("check");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    await action("/s/[id]?apply", {
      method: "POST",
      params: { id },
      data: { url, kind, note },
    });
    setBusy(false);
  };
  return (
    <section className="card">
      <label htmlFor="apply-url">Commit or PR that acts on it</label>
      <input
        id="apply-url"
        value={url}
        placeholder="https://github.com/…"
        onChange={(e) => {
          setUrl(e.target.value);
        }}
      />
      <label htmlFor="apply-kind">Kind (strongest first)</label>
      <select
        id="apply-kind"
        value={kind}
        onChange={(e) => {
          const k = KINDS.find((x) => x === e.target.value);
          if (k !== undefined) {
            setKind(k);
          }
        }}
      >
        {KINDS.map((k) => (
          <option key={k} value={k}>
            {k}
          </option>
        ))}
      </select>
      <label htmlFor="apply-note">What changed</label>
      <input
        id="apply-note"
        value={note}
        onChange={(e) => {
          setNote(e.target.value);
        }}
      />
      <div className="row" style={{ marginTop: 10 }}>
        <button
          type="button"
          className="primary"
          disabled={busy || url.trim() === ""}
          onClick={() => {
            save().catch(() => {
              setBusy(false);
            });
          }}
        >
          Record the fix
        </button>
      </div>
    </section>
  );
};

export default function SignalPage({ s }: Props) {
  const id = String(s.id);
  const form = useForm(
    "/s/[id]?update",
    {
      summary: s.summary,
      source: s.source,
      sourceUrl: s.sourceUrl,
      artifactUrl: s.artifactUrl,
      context: s.context,
      tags: s.tags.join(" "),
    },
    { params: { id } }
  );
  const isRoot = s.recursOf === null;
  return (
    <Shell>
      <p className="note">
        <Link href="/">← back</Link> · #{s.id} · {s.status} · {s.source} ·
        created by {s.createdBy}
      </p>
      <h1>{s.summary}</h1>
      <div className="meta">
        {s.sourceUrl !== "" && <a href={s.sourceUrl}>where it was said</a>}
        {s.artifactUrl !== "" && <a href={s.artifactUrl}>what it is about</a>}
        {s.questionUrl !== "" && (
          <a href={s.questionUrl}>the question that settles it</a>
        )}
        {s.tags.map((t) => (
          <span className="tag" key={t}>
            {t}
          </span>
        ))}
      </div>
      {s.context.length > 0 && <p className="context">{s.context}</p>}
      {s.statusNote !== "" && <p className="note">note: {s.statusNote}</p>}
      {s.appliedAt !== null && (
        <p className="note">
          fixed by {s.appliedKind} on {s.appliedAt.slice(0, 10)} ·{" "}
          <a href={s.appliedUrl}>{s.appliedUrl}</a>
        </p>
      )}

      {s.chain.length > 1 && (
        <>
          <h2>Same miss ({s.chain.length} times)</h2>
          <ul className="list">
            {s.chain.map((c) => (
              <li key={c.id}>
                <Link href={`/s/${c.id}`}>
                  {c.id === s.id ? <strong>{c.summary}</strong> : c.summary}
                </Link>
                <span className="count">{c.createdAt.slice(0, 10)}</span>
              </li>
            ))}
          </ul>
        </>
      )}

      {isRoot ? (
        <>
          <h2>Was it off?</h2>
          <section className="card">
            <Judge
              canReset={s.status !== "triage"}
              submit={async (decision, note, questionUrl) => {
                await action("/s/[id]?triage", {
                  method: "POST",
                  params: { id },
                  data: { decision, note, questionUrl },
                });
              }}
            />
          </section>
          {(s.status === "accepted" || s.status === "applied") && (
            <>
              <h2>Fix</h2>
              <Apply id={id} />
            </>
          )}
        </>
      ) : (
        <p className="note">
          This is a recurrence. Judge and fix it on{" "}
          <Link href={`/s/${s.recursOf}`}>#{s.recursOf}</Link>.
        </p>
      )}

      <h2>Edit</h2>
      <Form form={form} method="post" className="card">
        <label htmlFor="summary">Summary</label>
        <input
          id="summary"
          name="summary"
          value={form.data.summary}
          onChange={(e) => {
            form.setData("summary", e.target.value);
          }}
        />
        <label htmlFor="source">Source</label>
        <select
          id="source"
          name="source"
          value={form.data.source}
          onChange={(e) => {
            const v = SOURCES.find((x) => x === e.target.value);
            if (v !== undefined) {
              form.setData("source", v);
            }
          }}
        >
          {SOURCES.map((x) => (
            <option key={x} value={x}>
              {x}
            </option>
          ))}
        </select>
        <label htmlFor="sourceUrl">Where it was said (URL)</label>
        <input
          id="sourceUrl"
          name="sourceUrl"
          value={form.data.sourceUrl}
          onChange={(e) => {
            form.setData("sourceUrl", e.target.value);
          }}
        />
        <label htmlFor="artifactUrl">What it is about (URL)</label>
        <input
          id="artifactUrl"
          name="artifactUrl"
          value={form.data.artifactUrl}
          onChange={(e) => {
            form.setData("artifactUrl", e.target.value);
          }}
        />
        <label htmlFor="tags">Tags (space separated)</label>
        <input
          id="tags"
          name="tags"
          value={form.data.tags}
          onChange={(e) => {
            form.setData("tags", e.target.value);
          }}
        />
        <label htmlFor="context">Context</label>
        <textarea
          id="context"
          name="context"
          value={form.data.context}
          onChange={(e) => {
            form.setData("context", e.target.value);
          }}
        />
        <div className="row" style={{ marginTop: 12 }}>
          <button
            type="submit"
            className="primary"
            disabled={form.pending || !form.hasChanges}
          >
            Save
          </button>
          {form.recentlySuccessful && <span className="note">saved</span>}
        </div>
      </Form>

      <h2>History</h2>
      <ul className="list">
        {s.events.map((e) => (
          <li key={e.id}>
            <span>
              {e.action} by {e.actor}
            </span>
            <span className="count">{e.at.slice(0, 16).replace("T", " ")}</span>
          </li>
        ))}
      </ul>
    </Shell>
  );
}
