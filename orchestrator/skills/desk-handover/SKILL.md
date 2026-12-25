---
name: desk-handover
description: Hand the desk to a new session without losing anything. Use when the person wants a new session, or the conversation is about seventy percent full.
---

Only the orchestrator does this. A helper that reads this does its own order instead.

**Writing the card (old session).**

1. Finish the item in hand. Collect the helpers that are about to finish. A helper still running
   when this session ends loses its answer, so name it in the card.
2. Bring KEEP.md, DECISIONS.md and RULINGS.md up to date. What stands only in this conversation is
   gone tomorrow.
3. Write the card. "nothing" is a fine answer, an empty heading is not. With your file tool, write
   this into `state/draft.txt`, then run `node tools/desk.cjs card --text-file state/draft.txt`:

```
## Now
the next step, and where it lies
## Limits
what must not happen without a yes
## On hold and why
...
## Promised
...
```

4. Ask the person to open a second session in this folder and type `/desk-begin`. Stay open.

**Comparing (old session, after the new one read it).**

1. Read the card again, its "Read back" part above all.
2. Compare it with the files, not with your memory: KEEP.md, RULINGS.md, DECISIONS.md, orders/.
3. Wrong or missing: put the files right, say what is wrong, and ask the person to have the new
   session read back again.
4. Right: `node tools/desk.cjs card taken NUMBER`. Say goodbye and write nothing more.
