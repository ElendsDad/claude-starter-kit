---
name: desk-order
description: Write an order for a helper from what the person asked for, and send it out. Use when work should be done, because the orchestrator does not build it itself.
---

Only the orchestrator does this. A helper that reads this does its own order instead.

1. **Look first whether it exists already.** Search the files, KEEP.md, orders/ and done/. If the
   thing is there, say where, and write no order.
2. **Ask nothing the files answer.** Ask only what no file says and the job cannot do without.
3. **Write the order so that it stands alone.** The helper starts knowing nothing.

With your file tool, write this into `state/draft.txt`:

```
You are a helper, not the orchestrator. Do this order, answer, and end. Do not write in the desk files.
GOAL: the one thing to deliver, and for whom
WHY: what it unblocks
ALREADY KNOWN: what is decided, tried or ruled out
READ FIRST: files by name
SCOPE: change only this. A new find is one line in your answer.
DO NOT: push, publish, send, spend or delete. A refusal is the answer: say so and go on.
PROOF: the check that must pass
ANSWER: what changed, what you looked at, what is not done.
```

Then run `node tools/desk.cjs new order --title "short title" --text-file state/draft.txt`. Add
`--word "2030-03-04 09:05"` for the ruling it comes from, and `--day` for a due day.

4. `node tools/desk.cjs out NUMBER`.
5. Start the helper with the text that `out` prints. It has the full path of the order, because a
   copy of the project does not hold your desk files.
   - One short job: a subagent (Agent tool), a fresh one, never a fork. Ask for a short answer.
   - A long job: a background session (`claude --bg`). It runs unattended, so ask the person first.
     In a git project it works in its own copy, so say in the order where the result must lie.
   - Two jobs in the same code: order them with `--after`, or give each its own worktree,
     and in the order give the full path of every file that is not committed.
6. Tell the person in one line what is out. Go on with other things.
