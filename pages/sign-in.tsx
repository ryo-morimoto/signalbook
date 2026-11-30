import { useState } from "react";

import { authClient, errorText } from "../src/web/auth-client";

import "../src/web/style.css";
import type { Props } from "./sign-in.server";

// During an OAuth authorization the page URL carries the signed request (`sig`). Better Auth
// then continues the authorization itself after sign-in, so the page must not navigate away.
const inOAuthFlow = (): boolean =>
  new URLSearchParams(window.location.search).has("sig");

const SignInButton = ({
  label,
  run,
  next,
}: {
  label: string;
  run: () => Promise<string | null>;
  next: string;
}) => {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setError(null);
    const failed = await run();
    if (failed !== null) {
      setError(failed);
      setBusy(false);
      return;
    }
    if (!inOAuthFlow()) {
      window.location.assign(next);
    }
  };
  return (
    <>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => {
          go().catch(() => {
            setError("Something went wrong. Try again.");
            setBusy(false);
          });
        }}
      >
        {label}
      </button>
      {error !== null && <p className="error">{error}</p>}
    </>
  );
};

const createPasskey = async (): Promise<string | null> => {
  const { error } = await authClient.passkey.addPasskey({
    name: "signalbook",
    createSession: true,
  });
  return errorText(error);
};

const signIn = async (): Promise<string | null> => {
  const result = await authClient.signIn.passkey({ autoFill: false });
  return errorText(result?.error ?? null);
};

export default function SignIn({ hasOwner, signedIn, next }: Props) {
  let body = (
    <>
      <p className="note">
        Sign in with the passkey you created for signalbook.
      </p>
      <SignInButton label="Sign in with passkey" run={signIn} next={next} />
    </>
  );
  if (!hasOwner) {
    body = (
      <>
        <p className="note">
          No one owns this signalbook yet. Create a passkey to become its owner.
          Only one owner can exist; after this, the page only signs in.
        </p>
        <SignInButton
          label="Create your passkey"
          run={createPasskey}
          next={next}
        />
      </>
    );
  }
  return (
    <>
      <header className="bar">
        <span className="brand">signalbook</span>
      </header>
      <main>
        <h1>{hasOwner ? "Sign in" : "Create your passkey"}</h1>
        {signedIn && (
          <p className="note">
            You are signed in. <a href={next}>Continue</a>
          </p>
        )}
        {body}
      </main>
    </>
  );
}
