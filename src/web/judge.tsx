import { useState } from "react";

// What the human decides about a signal at triage.
export type Decision = "accept" | "dismiss" | "defer" | "reset";

export type Submit = (
  decision: Decision,
  note: string,
  questionUrl: string
) => Promise<void>;

// The three answers to "was it really off?": yes (and it could happen again),
// no (with the reason), or can't tell yet (with the brierbook question that will settle it).
export const Judge = ({
  submit,
  canReset = false,
}: {
  submit: Submit;
  canReset?: boolean;
}) => {
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<"choose" | "dismiss" | "defer">("choose");
  const [text, setText] = useState("");
  const send = async (decision: Decision) => {
    setBusy(true);
    await submit(
      decision,
      decision === "dismiss" ? text : "",
      decision === "defer" ? text.trim() : ""
    );
    setBusy(false);
  };
  const run = (decision: Decision) => {
    send(decision).catch(() => {
      // The form stays as it was; the user can try again.
      setBusy(false);
    });
  };
  if (mode !== "choose") {
    const dismissing = mode === "dismiss";
    return (
      <div className="row" style={{ marginTop: 10 }}>
        <input
          value={text}
          placeholder={
            dismissing
              ? "why: the critique was wrong, a one-off, …"
              : "brierbook question URL"
          }
          aria-label={dismissing ? "Why it was not off" : "Question URL"}
          onChange={(e) => {
            setText(e.target.value);
          }}
        />
        <button
          type="button"
          className="primary"
          disabled={busy || text.trim() === ""}
          onClick={() => {
            run(dismissing ? "dismiss" : "defer");
          }}
        >
          {dismissing ? "Not off" : "Wait for it"}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            setMode("choose");
            setText("");
          }}
        >
          Cancel
        </button>
      </div>
    );
  }
  return (
    <div className="row" style={{ marginTop: 10 }}>
      <button
        type="button"
        className="primary"
        disabled={busy}
        onClick={() => {
          run("accept");
        }}
      >
        It was off
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setMode("dismiss");
        }}
      >
        It wasn&apos;t
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setMode("defer");
        }}
      >
        Can&apos;t tell yet
      </button>
      {canReset && (
        <button
          type="button"
          disabled={busy}
          onClick={() => {
            run("reset");
          }}
        >
          Back to triage
        </button>
      )}
    </div>
  );
};
