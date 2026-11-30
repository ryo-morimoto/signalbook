---
name: signalbook
description: Record feedback signals on the user's work (a review comment, a colleague's remark, a reader's reply, a failing check, a later fix or revert, a doubt they had) in signalbook, help them judge whether it was really off, and propose the strongest fix for real misses. Use when the user mentions feedback, a critique, a correction, a mistake, "next time", "again", or pastes a review comment or a link to one.
---

# Catch the signal, judge it, act on the real misses

signalbook is the user's book of feedback signals: claims or signs that something they put out (code, docs, writing, research) was off. A signal is a claim, not a verdict. A review comment says something is wrong; it may be right or wrong. Whether it really was off is decided at triage, and some can only be decided later.

It exists to turn output into quality: catch each signal, judge it, act on the real misses with the strongest fix available, and check later whether the same miss comes back.

## Record

Describe the work, never the person: "the review says the retry loop swallows the timeout", not "I was careless". Feedback aimed at the self makes performance worse; feedback aimed at the task makes it better.

For work signals, keep confidential details out of the summary: describe the shape of the claim and leave internal URLs as links only.

1. If the user did not already ask you to, ask in one line whether to record it.
2. Call `similar_signals` with the gist. If one reads like the same miss, ask: "is this a recurrence of #N?"
3. Call `add_signal`:
   - `summary`: what was said or seen to be off, one or two lines.
   - `source`: `review`, `ci`, `rework` (fixed or reverted later), `reader`, `colleague`, `self` or `agent` (you noticed it).
   - `sourceUrl`: where it was said (the review comment, the message, the issue). Empty if the user noticed it themselves.
   - `artifactUrl`: what it is about (the PR, the doc, the post).
   - `context`: the repo, the issue, the situation.
   - `tags`: `repo:<name>`, `topic:<area>`, `critic:<who>` when useful.
4. If it is a recurrence, call `link_recurrence` with `of` set to the earlier signal. A recurrence takes the judgment and the fix of the first signal of its chain: do not judge it on its own. If that first signal was already applied, the fix did not hold (see Fix).

## Judge

Help the user answer "was it really off?", in one or two lines, then record their answer with `triage_signal`:

- **accept**: it was off, and the same miss could happen again. One-offs that were fixed on the spot are not worth keeping; dismiss them.
- **dismiss**, with the reason: it was not off (the critique was wrong, or a matter of taste), or a one-off. Acting on a wrong critique makes quality worse.
- **defer**: nobody can tell yet ("this will not scale", "readers will find this confusing"). Treat the critique as a prediction:
  1. If brierbook is available, create a question with its `create_question` tool about the claimed consequence: "Will <what the critique predicts> happen by <date>?", tagged `critic:<who>` and `signal:<id>`. Ask the user for their probability as brierbook says.
  2. Call `triage_signal` with `defer` and `questionUrl` set to the question's URL.
  3. When the question resolves, accept the signal if the critique came true, dismiss it if not (note: "settled by <question URL>").

  Over time, brierbook's calibration by `critic:<who>` shows whose critiques tend to come true.

## Fix

For an accepted signal, propose one place to act on it, strongest first:

1. A **check**: a hook, a lint rule, a test, a CI step. It works even when everyone forgets.
2. An **instruction**: CLAUDE.md or a skill. Only for what differs from the default; generic advice in instruction files does not help and costs tokens.
3. A **procedure**: a checklist or a style guide the user follows.

"Be more careful" is not a fix. If nothing stronger comes to mind, leave the signal accepted and say so.

Never act on it silently. Make the change as a commit or PR. After the user approves it, call `apply_signal` with its URL and `kind` (`check`, `instruction` or `procedure`). Apply to the first signal of a chain, not a recurrence.

If an applied signal recurs, the fix did not hold: propose one step stronger (a procedure becomes an instruction, an instruction becomes a check).
