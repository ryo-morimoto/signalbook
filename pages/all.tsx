import { Link } from "@void/react";

import { STATUSES } from "../src/core/schema";
import { Shell, SignalRow } from "../src/web/shell";
import type { Props } from "./all.server";

export default function All({ status, signals }: Props) {
  return (
    <Shell>
      <h1>All signals</h1>
      <p className="row note">
        <Link href="/all">all</Link>
        {STATUSES.map((s) => (
          <Link href={`/all?status=${s}`} key={s}>
            {s === status ? <strong>{s}</strong> : s}
          </Link>
        ))}
      </p>
      {signals.length === 0 ? (
        <p className="note">None.</p>
      ) : (
        <ul className="list">
          {signals.map((s) => (
            <SignalRow s={s} key={s.id} />
          ))}
        </ul>
      )}
    </Shell>
  );
}
