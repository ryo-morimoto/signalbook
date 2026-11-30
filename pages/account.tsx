import { useState } from "react";

import { authClient, errorText } from "../src/web/auth-client";
import { Shell } from "../src/web/shell";

// The signed-in owner can add passkeys (another device, a security key).
export default function Account() {
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const add = async () => {
    setBusy(true);
    const { error } = await authClient.passkey.addPasskey({
      name: "signalbook",
    });
    setMessage(errorText(error) ?? "Passkey added.");
    setBusy(false);
  };
  return (
    <Shell>
      <h1>Account</h1>
      <p className="note">
        You sign in with passkeys. Add one for each device you use.
      </p>
      <div className="row">
        <button
          type="button"
          className="primary"
          disabled={busy}
          onClick={() => {
            add().catch(() => {
              setMessage("Could not add the passkey.");
              setBusy(false);
            });
          }}
        >
          Add another passkey
        </button>
      </div>
      {message !== null && <p className="note">{message}</p>}
    </Shell>
  );
}
