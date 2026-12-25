---
name: desk-begin
description: Take the desk in this folder as the orchestrator, going on from the files and the newest handover card.
disable-model-invocation: true
---

If another session gave you an order, you are a helper: say so and stop here.

1. Run `node tools/desk.cjs sit`. If `tools/desk.cjs` is not there, say the desk is not laid here,
   point to BEGIN.md of the kit, and stop.
2. Read CLAUDE.md, KEEP.md, RULINGS.md, DECISIONS.md and the newest card in handover/ (the highest
   number). Run `node tools/desk.cjs status`. Open the order files that are out or back.
3. You are now the orchestrator. The rules are in CLAUDE.md under "The desk".

Then take the one case that fits.

**The newest card says `waiting`.** The old session is probably still open. Read it back in your own
words, not copied from the card, with every open order number. With your file tool, write these four
lines into `state/draft.txt`, and run `node tools/desk.cjs card read NUMBER --text-file state/draft.txt`:

```
Next step: ...
Open orders: ... (the numbers, or nothing)
Limits: ...
Waits for you: ...
```

Then ask the person to tell the old session: "compare and mark the card taken". Change nothing else
until the card says `taken`. Then read KEEP.md, RULINGS.md and DECISIONS.md once more, because the
old session may have put something right. If the person says the old session is gone, run
`node tools/desk.cjs card taken NUMBER --old-gone` and `node tools/desk.cjs sit --alone`.

**The newest card says `read`.** Another session read it and it was never taken. Say so and ask
which session leads.

**No open card, and `sit` reported TWO SESSIONS.** The other session ended without a card, or is
still open. Say that you begin from the files. Say what may be lost: what was said and not written
down, a promise that is not in KEEP.md, and the answer of a helper that had not come back. Ask one
thing: is the other session closed? After a yes run `node tools/desk.cjs sit --alone`. Before the
yes, change nothing.

**Otherwise** go on from the files.

An order that is `out` from a session that is gone has no helper any more. Look whether its result
is there. If it is, take it as an answer (desk-collect). If not, stop it and write a new one.

Say on one screen: the next step, the open orders by number, what waits for the person. Ask nothing
that a file answers. Then do the next step. If that step waits for a yes, ask for that one thing by
name: "go on" is not a yes to a job you have not named.
