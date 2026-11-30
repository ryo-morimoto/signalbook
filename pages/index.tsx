import { Link, action } from "@void/react";

import type { Signal } from "../src/core/schema";
import { Judge } from "../src/web/judge";
import { Shell, SignalRow } from "../src/web/shell";
import type { Props } from "./index.server";

// A signal waiting to be judged: was it really off?
const Triage = ({ s }: { s: Signal }) => (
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
    <Judge
      submit={async (decision, note, questionUrl) => {
        await action("/?triage", {
          method: "POST",
          data: { id: s.id, decision, note, questionUrl },
        });
      }}
    />
  </article>
);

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
  pending,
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
      <h2>Was it off?</h2>
      {triage.length === 0 ? (
        <p className="note">
          Nothing to judge. Tell your agent when your work gets a critique, a
          failing check or a later fix.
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
        title="Can't tell yet"
        empty="Nothing waiting on a question."
        list={pending}
      />
      <Section
        title={`Came back in the last ${days} days`}
        empty="No recurrences."
        list={recurred}
      />
    </Shell>
  );
}
