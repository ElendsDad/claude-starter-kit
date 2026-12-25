# The daily look

## The rule
Once a day a program looks at the work itself, until it finds nothing: what was written by hand again and again, which files load at every start and are too long, how often a guard said no, which workers ended without finishing. Each find gets a name and a day, or one line why not. What repeats becomes a saved script with a help line and a test that can fail. When it helps one session, ask whom else it helps, and put it there that day.

## Why
In one day our workers wrote the same small text replacing program more than two thousand times. Each wrote it only once or twice, so nobody saw it. A nearly finished improvement also sat in our own report for a whole day.

## How to do it
From your project folder:

```text
node path/to/claude-starter-kit/tools/daily-look.cjs
```

It reads Claude Code's session files of the last 24 hours. It writes and sends nothing. It shows no conversation, only names of programs and scripts found on your computer and a few subcommands. A script named after a client would show that name. It does not count workers that ended unfinished.

Claude Code's documentation says the form of these files is internal and can change. When the look meets a message, a call or a command in a form it does not know, it says UNREADABLE and ends with a code that is not zero. It cannot notice every change: a refusal in new words, or an error marked in a new way, can still be missed. So "nothing found" means that it saw nothing, not that nothing happened.

Keep the finds in [DAILY-LOOK.md](../templates/DAILY-LOOK.md).
