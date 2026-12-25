# Keeping the desk

A conversation gets shortened and sessions end. What is in a file stays.

## What goes where

| What | Where |
| --- | --- |
| what is open now, and the next step | `KEEP.md`, the state file, under 2,700 characters |
| the person's words that decide something | `RULINGS.md`, by `desk.cjs decide` |
| what waits for the person | `DECISIONS.md` |
| each job for a helper, with its answer and what was looked at | `orders/`, then `done/` |
| one line for each step | `state/LOG.md`, written by the programs |
| one lasting fact | a file in `memory/` |
| the note for the next session | `handover/`, a card |
| anything cut from a file that loads every time | `archive/`, word for word |

The full list, and the form of each file, is in [FORMS.md](../system/FORMS.md).

**State** is what is true now. Change it after each real step. **The log** is history: only added
to, never read to find out what is open.

**Memory** is `memory/INDEX.md`, one line for each fact, and one small file for each, with where the
fact came from. Read the index, then only the file you need. Take a fact out when it is no longer
true.

**The archive** keeps what you cut.

## How full the conversation is

`/context` shows it, and so does the status line if you took it. A piece of advice: from about
seventy percent, finish the item in hand and write the card, and hand over before ninety. The two
numbers are a rule of thumb, not a measurement. The status line counts up to the point where Claude
Code shortens the conversation by itself.

## When it is shortened

Claude Code replaces the conversation by a summary, on its own or when you type `/compact`. Details
can go. If you took the hooks of the kit (small programs Claude Code runs by itself), one keeps a
dated copy of `KEEP.md` before, and one shows Claude `KEEP.md` again after. `CLAUDE.md` is read
again too. After that, Claude reads the newest card and runs `node tools/desk.cjs status`.

## The handover

The old session writes a card with `/desk-handover`. You open a second session in the same folder
and type `/desk-begin`. The new one reads the card and the files, and writes into the card, in its
own words: the next step, the open orders, the limits, what waits for you. Then you tell the old
one to compare. It compares with the files, marks the card taken, and ends.

If the old session is gone, the new one begins from the files and says so. What may be lost: what
was said and not written, and answers of helpers that had not come back.

Only one session leads. The program notices a second one and says so. It does the same after
`/clear`, which starts the conversation over: type `/desk-begin` and say the old one is closed.
