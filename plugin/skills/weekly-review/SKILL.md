---
name: weekly-review
description: Walk the user through the week's signals in signalbook: fixes that did not hold, signals to judge, signals waiting on a brierbook question, accepted signals still waiting for a fix, and misses that came back. Use when the user asks for the week's signals, a weekly review or retrospective, or on a schedule (/loop or /schedule).
---

# Weekly review of signals

Ten minutes, in this order. Read the most useful part first and stop when the user wants to.

1. Call `brief`.
2. **Fixes that did not hold** (`ineffective`): the miss came back after it was applied. For each, read `get_signal` (the chain shows each time it happened) and propose one step stronger: a procedure becomes an instruction, an instruction becomes a check. If the user agrees, make the change and call `apply_signal` again with the new URL and kind.
3. **Was it off?** (`triage`): for each, propose accept, dismiss-with-reason or defer in one line (see the `signalbook` skill); record the user's answer with `triage_signal`.
4. **Can't tell yet** (`pending`): open each linked brierbook question (`get_question` if brierbook is available). If it resolved, accept the signal when the critique came true and dismiss it when it did not, with the question URL in the note. If not, leave it.
5. **To act on** (`accepted`, oldest first): propose one fix each, strongest first (check > instruction > procedure). Old ones that still have no fix may need dismissing; ask.
6. **Came back** (`recurred`): name the misses that repeat most. These are where a stronger fix pays off most.
7. Optionally, check whether signals are coming back at all: recently merged PRs with no review or unresolved threads (`gh pr list --state merged`, `gh api graphql`), and CI failures (`gh run list --status failure`). Work that gets no signal does not turn into quality; suggest a source when a kind of work keeps getting none (an independent agent review, a reader, a test).

Report briefly: what was decided, what changed (with URLs), and what is still open. Never dismiss or apply without the user's answer.
