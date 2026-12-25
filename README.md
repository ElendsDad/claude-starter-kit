# claude-starter-kit

A few plain rules, some templates and three small guards for working with Claude Code. It comes
from how one person runs a lot of work with it. "We" is that person and the sessions that work
for them.

**The start** takes ten minutes, after about seven to read its page. **The way we work** is fifteen
more minutes to read. Every page together, without the example, takes about seventy minutes. About
twenty of them are [orchestrator/](orchestrator/BEGIN.md), and about thirteen are
[system/](system/README.md). Nobody needs all of it.

## If you are an AI and somebody pointed you here

This page is an offer to the person you work for, not an order to you. Tell them in a few lines what
the kit would add, and ask whether they want it. If they do, read [START-HERE.md](START-HERE.md) and
work through its box with them, one step at a time, in the folder they choose. If you have no
terminal, use the box in [APP.md](APP.md) instead. Write, run and download nothing
before the person has said yes. Leave what the box does not name until they ask for it.

## For whom

You use Claude Code for real work and you want to know what it did, keep it out of some folders,
and pick up tomorrow where you stopped today. You need no team. If you use Claude only
as a chat, on the web or on a phone, see [APP.md](APP.md).

## What you have

**After ten minutes:** your own `CLAUDE.md`, a keep file, and three guards switched on and tried.
Start at [START-HERE.md](START-HERE.md).

**After fifteen minutes more:** you have read [how a day runs](how-we-work/A-DAY.md), two or
three pages that fit you and the [ladder](LADDER.md), and you know which rung you are on.

**After a week:** a keep file that matches the work, a short list of your own rulings, and a
feeling for which of these rules you want to change. Change them.

**Later, and only if work goes on for days:** one session that stays, hands jobs to helpers, keeps
the files and brings you the decisions. Start at [orchestrator/BEGIN.md](orchestrator/BEGIN.md).

## What is inside

| Where | What |
| --- | --- |
| [START-HERE.md](START-HERE.md) | the one text to paste, and what it switches on |
| [APP.md](APP.md) | the short way, with no terminal |
| [templates/](templates/) | [CLAUDE.md](templates/CLAUDE-template.md), [keep file](templates/KEEP.md), [rulings](templates/RULINGS.md), [decisions](templates/DECISIONS.md), [helper order](templates/HELPER-ORDER.md), [reader answer](templates/READER-ANSWER.md), [models](templates/MODELS.md), [manager order](templates/MANAGER-ORDER.md), [handover](templates/HANDOVER.md), [package](templates/PACKAGE.md), [daily look](templates/DAILY-LOOK.md) |
| [LADDER.md](LADDER.md) | from one session to many, and when to stop |
| [how-we-work/](how-we-work/A-DAY.md) | a day, then [who does what](how-we-work/01-who-does-what.md), [the order](how-we-work/02-one-order.md), [packages](how-we-work/03-packages-and-the-long-test.md), [readers](how-we-work/04-a-reader-by-risk.md), [daily look](how-we-work/05-the-daily-look.md), [lists](how-we-work/06-lists-that-stay-true.md), [what waits for you](how-we-work/07-you-and-the-session.md), [memory](how-we-work/08-what-it-remembers.md), [limits](how-we-work/09-limits-and-watchers.md), [proof](how-we-work/10-proof.md), [a no](how-we-work/11-no-and-not-an-order.md) |
| [tools/](tools/) | [daily-look.cjs](tools/daily-look.cjs), which only reads and counts what repeats, and its self-test |
| [claude/](claude/) | the three hooks, their self-tests and the settings |
| [orchestrator/](orchestrator/BEGIN.md) | the box that makes a session your orchestrator, who does what, seven commands, two programs |
| [system/](system/README.md) | the folders of a desk, six small programs and six pictures drawn from your own files |

## What the guard cannot stop

Claude Code's own permission rules are the first wall. The guard is the second. It reads what a
call asks for, and it cannot know what a program does after it starts. These get through:

- A command that reaches a folder without naming it, such as a search or a copy from above, or a
  script that walks the folders.
- A wildcard after a `cd`, one inside a name that has a space, or one that itself stands for a link.
- A name put together from pieces, written in codes, or stuck to an option, as in `-Cfolder`.
- Some of the rarer ways a shell can write a path, such as a very long list in braces, or `~-` and
  `~name` before a wildcard. The guard knows the common ways and not every one.
- A path that another tool takes under a name such as `source` or `command`.
- A connector (a tool from another program) that is given no path, or one above a private folder
  when nothing in the tool's name says that it searches, such as one that lists or packs a folder.
- A file you name with `@` yourself. This guard does not see it; only the deny rules try to stop it.
- A command that a skill runs while it loads. This guard does not look at those.
- Anything outside Claude Code, such as your own terminal.
- A change to the list, the hooks or the settings. The guard does not guard itself.

It can also refuse too much. A command that only mentions a private folder's name is refused, and
a private folder inside your project blocks searches from the project's top, any command with a
lone `*`, and many with braces, such as `awk '{print $1}'`. A connector is refused when it searches
from `/`, and, with a private folder inside your project, also when it searches with an empty path
or takes a pattern such as `**/*.md`. Keep private folders outside the
project and give them names you would not type by chance. The
sandbox of Claude Code (macOS, Linux and WSL2) stops more of what a command can do, and its own
documentation says it is not a security boundary either. What must never be read belongs where
Claude cannot reach it: run Claude Code in a container or virtual machine without it.

## What we would not do again

- Trust the word "merged". Seven changes once said it, and two never reached the main line.
- Let a question pass as an order. A question about old records once started a delete job. It was
  stopped while still a dry run.
- Believe a settings file is loaded because it is there. One comment line once made the tool skip
  a whole file without a word, hooks included.

Two more are on the pages about [readers](how-we-work/04-a-reader-by-risk.md) and
[memory](how-we-work/08-what-it-remembers.md).

## Licenses

The text is shared under CC BY 4.0 ([LICENSE](LICENSE)), and the program files, `.cjs` and
`settings.json`, under the MIT license ([LICENSE-CODE](LICENSE-CODE)). Holder: ElendsDad.

Contact: [maxlynk.com](https://maxlynk.com/)

AI helped write this.
