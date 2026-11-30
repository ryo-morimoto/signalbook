import { useState } from "react";

import { authClient, errorText } from "../src/web/auth-client";
import { describeScope } from "../src/web/scopes";
import { Shell } from "../src/web/shell";
import type { Props } from "./device.server";

type Decision = "approve" | "deny";

const EnterCode = ({
  userCode,
  error,
}: {
  userCode: string;
  error: string | null;
}) => (
  <form method="get" action="/device" className="card">
    <label htmlFor="user_code">The code your terminal shows</label>
    <input
      id="user_code"
      name="user_code"
      defaultValue={userCode}
      placeholder="ABCD-1234"
      autoComplete="off"
      autoCapitalize="characters"
      required
    />
    <div className="row">
      <button type="submit" className="primary">
        Continue
      </button>
    </div>
    {error !== null && <p className="error">{error}</p>}
  </form>
);

export default function Device({ userCode, request, error }: Props) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string | null>(null);
  if (request === null) {
    return (
      <Shell>
        <h1>Sign in a device</h1>
        <EnterCode userCode={userCode} error={error} />
      </Shell>
    );
  }
  const decide = async (decision: Decision) => {
    setBusy(true);
    const call =
      decision === "approve"
        ? authClient.device.approve
        : authClient.device.deny;
    const { error: failed } = await call({ userCode });
    setResult(
      errorText(failed) ??
        (decision === "approve"
          ? "Approved. Go back to your terminal."
          : "Denied. The device gets no access.")
    );
  };
  const run = (decision: Decision) => {
    decide(decision).catch(() => {
      setResult("Something went wrong. Try again.");
      setBusy(false);
    });
  };
  const name = request.clientName ?? "An unnamed client";
  return (
    <Shell>
      <h1>Sign in a device</h1>
      <section className="card">
        <p>
          Code <strong>{userCode}</strong>
        </p>
        <p>
          <strong>{name}</strong> (it says so itself; client{" "}
          <code>{request.clientId}</code>) asks to:
        </p>
        <ul>
          {request.scopes.map((s) => (
            <li key={s}>
              <code>{s}</code>: {describeScope(s)}
            </li>
          ))}
        </ul>
        {request.resources.length > 0 && (
          <p className="note">For: {request.resources.join(", ")}</p>
        )}
        <p className="note">
          Approve only if this code is showing right now on a device you have,
          for example the terminal where you ran <code>signalbook login</code>.
          Never approve a code someone sent you.
        </p>
        {request.status === "pending" && result === null ? (
          <div className="row">
            <button
              type="button"
              className="primary"
              disabled={busy}
              onClick={() => {
                run("approve");
              }}
            >
              Approve
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                run("deny");
              }}
            >
              Deny
            </button>
          </div>
        ) : (
          <p className="note">
            {result ?? `This request is ${request.status}.`}
          </p>
        )}
      </section>
    </Shell>
  );
}
