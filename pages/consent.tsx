import { useState } from "react";

import { authClient, errorText } from "../src/web/auth-client";
import { describeScope } from "../src/web/scopes";
import { Shell } from "../src/web/shell";
import type { Props } from "./consent.server";

export default function Consent({ request }: Props) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (request === null) {
    return (
      <Shell>
        <h1>Authorization request</h1>
        <p className="error">
          This request was changed or has expired. Start again from the app.
        </p>
      </Shell>
    );
  }
  // Better Auth sends the browser back to the client after the decision.
  const decide = async (accept: boolean) => {
    setBusy(true);
    const { error: failed } = await authClient.oauth2.consent({ accept });
    const text = errorText(failed);
    if (text !== null) {
      setError(text);
      setBusy(false);
    }
  };
  const run = (accept: boolean) => {
    decide(accept).catch(() => {
      setError("Something went wrong. Try again.");
      setBusy(false);
    });
  };
  const name = request.clientName ?? "An unnamed client";
  return (
    <Shell>
      <h1>Allow access?</h1>
      <section className="card">
        <p>
          <strong>{name}</strong> (it says so itself; client{" "}
          <code>{request.clientId}</code>) wants to use your signalbook.
        </p>
        <p className="note">The answer goes to {request.destination}.</p>
        <p>It asks to:</p>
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
          Allow only if you just started this from an app you use.
        </p>
        <div className="row">
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={() => {
              run(true);
            }}
          >
            Allow
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              run(false);
            }}
          >
            Deny
          </button>
        </div>
        {error !== null && <p className="error">{error}</p>}
      </section>
    </Shell>
  );
}
