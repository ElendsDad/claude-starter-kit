# The forms

Every program and every skill of the kit reads and writes the same few plain files. This page is
their one home. A program that meets something it does not know leaves it as it is and says so.

## The folder

The desk is the folder where the orchestrator works: your project, or a folder of its own.

| Name | What is in it | Who writes | When it leaves |
| --- | --- | --- | --- |
| `KEEP.md` | the state: what is open now | the orchestrator, after each real step | never, it stays short |
| `RULINGS.md` | your words, word for word, with our reading | `desk decide` | an old one moves to `rulings/` |
| `DECISIONS.md` | the one list of what waits for you | the orchestrator, or `waiting` | when you answered |
| `orders/` | one file for each order that is waiting, out or back | `desk order`, `desk collect` | to `done/` after somebody looked |
| `done/` | orders that were looked at or stopped, with the answer inside | `desk collect` | after some months, to `archive/` |
| `letters/` | numbered notes between sessions | any session | to `archive/` when read and answered |
| `rulings/` | older rulings, one file for each month, word for word | the orchestrator | never |
| `waiting-for-you/` | only the papers that belong to an item in `DECISIONS.md` | the orchestrator | with the item |
| `memory/` | `INDEX.md` and one file for each fact | the orchestrator | when it is no longer true |
| `state/` | `LOG.md` and what the programs last saw | the programs | the log moves to `archive/` each month |
| `handover/` | the cards for the next session | `desk handover` | never |
| `managers/` | one file for each lasting helper: its field, its limits | the orchestrator | when it ends, to `archive/` |
| `reports/` | what helpers found, `reports/graphs/`, `reports/board.html` | helpers and programs | when nobody needs it |
| `tools/` | the programs, and `TOOLS.md`, their list | whoever saves a script | when nobody runs it |
| `archive/` | what was cut, word for word | everybody | never |

## Rules for all of them

- UTF-8 text. Line ends are written as `\n`, and `\r\n` is read too.
- Time is local time with its distance from UTC: `2030-03-04T09:05:00+01:00`. A day is `2030-03-04`.
- A head is the block between two lines `---` at the top of a file, one `name: value` in a line.
  A value is everything after the first colon and space, on that one line, with no quotes. An empty
  value is allowed. Names nobody knows are kept. This is plain text, not YAML.
- A number is four digits, `0001`, the next free one over all files of that kind, the done and
  archived ones too. A numbered file is made in a way that fails when it exists; then the next
  number is tried.
- A `README.md` in a folder is a note about the folder. No program takes it for a letter or an order.
- A file is changed by writing a new one beside it and renaming it. A program never leaves half a file.

## An order: `orders/0007-short-name.md`

Head: `id`, `title`, `for` (`helper`, `reader`, or the name of a file in `managers/`), `by`,
`state`, `after` (the numbers that must be done first, with commas), `created`, `out`, `back`,
`looked`, `package`, `day` (when it is due), `word` (the time in `RULINGS.md` it comes from),
`proof` (what was looked at, in one line).

`state` is one of `waiting`, `out`, `back`, `done`, `stopped`. `done` needs `looked` and `proof`.

Then the text of the helper order, a heading `## Answer` with what the helper wrote, and a heading
`## Looked at` with what the orchestrator itself opened, viewed or counted.

## A ruling, in `RULINGS.md`

One row of its table, newest at the top: `| 2030-03-04 09:05 | "the words" | our reading |`.
A `|` in the words is written `\|`, a new line `<br>`. The time is also its name; a second one in
the same minute gets `2030-03-04 09:05b`. The example row of the template is not a ruling.

## An item that waits, in `DECISIONS.md`

`## the item`, then lines that begin `- Question: `, `- Options: `, `- I would pick: `,
`- What waits: `, `- Minutes: `, `- Day: `, `- Since: `. `Day` is written like `2030-03-04`. Leave it
empty when there is none. An item whose heading begins with `Example` does not count.

## A letter: `letters/0003-from-to-short-name.md`

Head: `id`, `from`, `to`, `time`, `needs` (`answer` or `nothing`), `about`, `read` (empty, or the
time), `answers` (the number of the letter it answers). Then the text.

## A manager: `managers/name.md`

Head: `name`, `field`, `to`, `state` (`active` or `ended`), `since`, `ended`. Then its order.

## A card: `handover/0002-short-name.md`

Head: `id`, `from`, `to`, `time`, `state` (`waiting`, `read`, `taken`), `read`, `taken` (the two
times). Then the headings `## Now`, `## Limits`, `## On hold and why`, `## Promised`,
`## Open orders`, `## Read back` (written by the new session, in its own words).

## Memory

`memory/INDEX.md` has one line for each fact: `- [title](file.md): why it matters`. The file has a
head `title`, `written`, `source`, then one fact.

## The state folder

- `LOG.md`: one line for each step, only added to: `time | kind | number or name | words`. Kinds:
  `word`, `order`, `out`, `back`, `done`, `stopped`, `waits`, `answered`, `letter`, `handover`,
  `gate`, `note`.
- `context.jsonl`: one line each time a number changes:
  `{"time":"","session":"","percent":0,"fiveHour":0,"week":0}`. `percent` is how full the
  conversation is, the other two how much of the allowance is used, all from 0 to 100. What is not
  known is `null`, never 0.
- `gate.json`: `{"time":"","answer":"","cpu":0,"memory":0,"week":0,"why":""}`. `answer` is `yes`,
  `no` or `unknown`; `cpu` and `memory` are percent in use.
- The head of a file is the truth. `LOG.md` is only history: no program reads a state out of it, and
  every program that changes a state adds its line there.
- A program may keep one more file of its own in `state/`, under its own name.
- `watch.json`: `{"looked":"","woke":"","read":0,"unreadable":0}`.

## What every program does

- It works in the desk, the folder it is started from, or in `--desk FOLDER`. It touches nothing
  outside it and sends nothing.
- It ends with 0 when all is well, 1 when the answer is no or something is wrong, 2 when it could
  not look. "Unreadable", "nothing there" and "all well" are three different lines.
- `--help` says in five lines what it does and what it never does.
- Its self-test runs in a throwaway folder, ends with 0, and with `--plant` it must fail.
- Node.js only, no packages, one file that can be read in a few minutes.
