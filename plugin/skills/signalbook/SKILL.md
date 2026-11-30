---
name: signalbook
description: Record error signals the user's work gets back (review comments, a colleague's remark, a reader's reply, a bug or revert found later, a mistake they noticed) in signalbook, and propose the strongest fix. Use when the user mentions feedback, a correction, a mistake, "next time", "again", or pastes a review comment or a link to one.
---

# Catch the signal, act on it

signalbook is the user's book of error signals: things they put out (code, docs, writing, research) that came back off the mark. It exists to turn output into quality: each signal is caught, acted on with the strongest fix available, and checked later by whether the same miss comes back.

## What goes in

Only misses that could happen again. Leave out one-off slips that were fixed on the spot (a typo caught in the same PR, a flaky CI run).

Describe the work, never the person: "the retry loop swallowed the timeout", not "I was careless". Feedback aimed at the self makes performance worse; feedback aimed at the task makes it better.

For work signals, keep confidential details out of the summary: describe the shape of the miss and leave internal URLs as links only.

## Record

1. If the user did not already ask you to, ask in one line whether to record it.
2. Call `similar_signals` with the gist. If one reads like the same miss, ask: "is this a recurrence of #N?"
3. Call `add_signal`:
   - `summary`: what was off, one or two lines.
   - `source`: `review`, `ci`, `rework` (fixed or reverted later), `reader`, `colleague`, `self` or `agent` (you noticed it).
   - `sourceUrl`: where it was said (the review comment, the message, the issue). Empty if the user noticed it themselves.
   - `artifactUrl`: what was off (the PR, the doc, the post).
   - `context`: the repo, the issue, the situation.
   - `tags`: `repo:<name>`, `topic:<area>` when useful.
4. If it is a recurrence, call `link_recurrence` with `of` set to the earlier signal.

## Sort and fix

Propose, in one or two lines:

- **Sort**: accept it, or dismiss it with a reason (a wrong critique, a one-off). Critiques can be wrong; acting on a wrong one makes quality worse. Record the user's decision with `triage_signal`.
- **Fix**: one place to act on it, strongest first:
  1. A **check**: a hook, a lint rule, a test, a CI step. It works even when everyone forgets.
  2. An **instruction**: CLAUDE.md or a skill. Only for what differs from the default; generic advice in instruction files does not help and costs tokens.
  3. A **procedure**: a checklist or a style guide the user follows.

  "Be more careful" is not a fix. If nothing stronger comes to mind, leave the signal accepted and say so.

Never act on it silently. Make the change as a commit or PR. After the user approves it, call `apply_signal` with its URL and `kind` (`check`, `instruction` or `procedure`). Apply to the first signal of a chain, not a recurrence.

If an applied signal recurs, the fix did not hold: propose one step stronger (a procedure becomes an instruction, an instruction becomes a check).
