---
name: desk-daily-look
description: Look once a day at the work itself, at repeated commands, refused calls and what loads at every start, and give each find an owner.
disable-model-invocation: true
---

1. If `tools/daily-look.cjs` is not there, say "The daily look program is not in tools/, so I skip
   it." and stop.
2. Run `node tools/daily-look.cjs`. It reads Claude Code's own session files of the last day on this
   computer and sends nothing.
3. If it says UNREADABLE, or ends with another code than 0, say so. Unreadable is not zero and not "all well".
4. Every find gets a name (who takes it) and a day, or one line why not. What the person must
   decide goes into DECISIONS.md. What is ours goes into KEEP.md as an open line.
5. A command written by hand again and again becomes a saved script in tools/, with a help line, a
   test that can fail, and a line in tools/TOOLS.md. That is a helper's order.
6. One screen: the finds, who has each, by when.
