import { Link, action } from "@void/react";
import { useState } from "react";

import type { Signal } from "../src/core/schema";
import { Shell, SignalRow } from "../src/web/shell";
import type { Props } from "./index.server";

// A signal waiting to be sorted: accept it, or dismiss it with a reason.
const Triage = ({ s }: { s: Signal }) => {
  const [busy, setBusy] = useState(false);
  const [why, setWhy] = useState("");
  const [dismissing, setDismissing] = useState(false);
  const send = async (decision: "accept" | "dismiss") => {
    setBusy(true);
    await action("/?triage", {
      method: "POST",
      data: { id: s.id, decision, note: decision === "dismiss" ? why : "" },
    });
    setBusy(false);
  };
  const run = (decision: "accept" | "dismiss") => {
    send(decision).catch(() => {
      setBusy(false);
    });
  };
  return (
    <article className="card">
      <Link href={`/s/${s.id}`} className="title">
        {s.summary}
      </Link>
      <div className="meta">
        <span>{s.source}</span>
        {s.sourceUrl !== "" && <a href={s.sourceUrl}>source</a>}
        {s.tags.map((t) => (
          <span className="tag" key={t}>
            {t}
          </span>
        ))}
      </div>
      {s.context.length > 0 && (
        <details>
          <summary>context</summary>
          <p className="context">{s.context}</p>
        </details>
      )}
      {dismissing ? (
        <div className="row" style={{ marginTop: 10 }}>
          <input
            value={why}
            placeholder="why not: a wrong critique, a one-off, …"
            aria-label="Why dismiss"
            onChange={(e) => {
              setWhy(e.target.value);
            }}
          />
          <button
            type="button"
            disabled={busy || why.trim() === ""}
            onClick={() => {
              run("dismiss");
            }}
          >
            Dismiss
          </button>
        </div>
      ) : (
        <div className="row" style={{ marginTop: 10 }}>
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => {
              run("accept");
            }}
          >
            Act on it
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setDismissing(true);
            }}
          >
            Not this one
          </button>
        </div>
      )}
    </article>
  );
};

const Section = ({
  title,
  empty,
  list,
}: {
  title: string;
  empty: string;
  list: Array<Signal>;
}) => (
  <>
    <h2>{title}</h2>
    {list.length === 0 ? (
      <p className="note">{empty}</p>
    ) : (
      <ul className="list">
        {list.map((s) => (
          <SignalRow s={s} key={s.id} />
        ))}
      </ul>
    )}
  </>
);

export default function Home({
  ineffective,
  triage,
  accepted,
  recurred,
  days,
}: Props) {
  return (
    <Shell>
      {ineffective.length > 0 && (
        <>
          <h2 className="miss">Fixed, but it came back</h2>
          <p className="note">
            Make the fix one step stronger: a procedure becomes an instruction,
            an instruction becomes a check.
          </p>
          {ineffective.map((s) => (
            <article className="card miss" key={s.id}>
              <Link href={`/s/${s.id}`} className="title">
                {s.summary}
              </Link>
              <div className="meta">
                <span>
                  fixed by {s.appliedKind} ·{" "}
                  <a href={s.appliedUrl}>{s.appliedAt?.slice(0, 10)}</a>
                </span>
                <span>×{s.recurrences + 1}</span>
              </div>
            </article>
          ))}
        </>
      )}
      <h2>To sort</h2>
      {triage.length === 0 ? (
        <p className="note">
          Nothing to sort. Tell your agent when something you put out comes back
          off the mark.
        </p>
      ) : (
        triage.map((s) => <Triage s={s} key={s.id} />)
      )}
      <Section
        title="To act on"
        empty="Nothing accepted and waiting for a fix."
        list={accepted}
      />
      <Section
        title={`Came back in the last ${days} days`}
        empty="No recurrences."
        list={recurred}
      />
    </Shell>
  );
}
