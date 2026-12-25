# Begin with an orchestrator

Most days need no orchestrator. An orchestrator is one session that stays, hands work to helpers,
keeps your files and brings you the decisions. A helper is a second Claude that gets one written
job and then ends. The sign that you want one is on the [ladder](../LADDER.md): work goes on for
days and you are the bottleneck. New to Claude Code? Read
[the first time](../START-HERE.md#the-first-time) first.

Open Claude Code in the folder you want to work in, and paste the whole box.

```text
This is the box from BEGIN.md of the claude-starter-kit. With it I make this session my orchestrator, in this folder. Go in this order. Where a step needs my answer, ask and wait. If anything refuses you, stop that step, tell me, and do not go round it.
1. Get the kit. If a folder named claude-starter-kit sits beside this one, use it. If not, clone https://github.com/ElendsDad/claude-starter-kit into a folder beside this one. If git is missing or refused, stop and ask me to put the kit there myself. Read its orchestrator/WHO.md and orchestrator/KEEPING.md.
2. The ten minute start. If KEEP.md, RULINGS.md and DECISIONS.md are here, it was done: go on, and do not ask its questions again. If not, do it now, by the box in START-HERE.md of the kit, all its steps. What I answer there counts below too: never ask me the same thing twice.
3. Read CLAUDE.md, KEEP.md, RULINGS.md, DECISIONS.md and the newest card in handover/, if there is one. A card is the note an earlier session left for the next one.
4. Lay the desk, which is this folder with its working files. Show me all of this first, then wait for one yes:
- folders: if the kit has system/make-folders.cjs, run it with node from this folder, after reading its --help. If not, run node tools/desk.cjs folders after the copy.
- programs and commands: orchestrator/tools/*.cjs and tools/*.cjs of the kit go into tools/, and each orchestrator/skills/desk-*/SKILL.md into .claude/skills/ under the same folder name. For each file say where it goes and what it does, in one line. Never over an existing file: look first, then one copy command for each, of a kind that cannot overwrite where this computer has one, such as cp -n. PowerShell has no such command: there, look right before each copy. If a file is there already, say so and leave it.
- CLAUDE.md: add the lines of orchestrator/CLAUDE-LINES.md at its end, shown to me word for word. If there is an AGENTS.md and no CLAUDE.md, the new CLAUDE.md starts with the line @AGENTS.md.
- tools/TOOLS.md: one line for each program.
- status line: if I have none in this project or in my own settings, offer one as statusLine in .claude/settings.local.json: the command is node and then the full path of tools/context-line.cjs in quotes, with forward slashes. That path is of this computer only, so in a git project the file belongs in .gitignore. If I have one, say so and leave it unless I say yes to replacing it.
- others who can see this folder: if it is a git project, show me the lines for .gitignore that keep my words out of it, and add them on the same yes: /KEEP.md /RULINGS.md /DECISIONS.md /orders/ /done/ /letters/ /rulings/ /waiting-for-you/ /memory/ /state/ /handover/ /managers/ /reports/ /archive/ /.claude/private-folders.txt /.claude/keep-backups/ /.claude/kit-undo/ /.claude/settings.local.json. Leave out any that holds my project's own files, and say which. What git follows already stays in it: tell me if there is any.
- undo: a line in .claude/kit-undo/UNDO.md for each file you make or change, written with your file tool, and a copy there of each file before you change it.
Then run each new self-test in tools/, once plain (it must pass) and once with --plant (it must fail). Then run node tools/desk.cjs sit. Then ask me to type /compact, so that the new lines in CLAUDE.md are read in, for you and for your helpers.
5. Tell me in five lines who you are now, what you never do yourself, and what you ask me before.
6. Ask me these five questions, one at a time. Where a file or an earlier answer already tells you, say what you found in one line and go to the next.
a. What should be finished, and by when?
b. What may you decide without me?
c. When and how do I want to hear from you, and in which time zone?
d. What is already begun, and where does it lie?
e. Which small job goes out first?
Write each answer down as soon as you have it: my word with node tools/desk.cjs decide, the state in KEEP.md.
7. Send the first order out: node tools/desk.cjs new order, then out, then a real helper with your Agent tool, a fresh one and not a fork. When it comes back: node tools/desk.cjs back, then open the thing itself, then looked with what you saw. Then one screen for me: what was done, what waits for me, what is next.
```

## What will happen

Claude reads the kit, and does the ten minute start if you have not done it. It shows you every
file before it copies it, and Claude Code may ask you to allow writing into `.claude`. Twice you type
`/compact`: in the ten minute start and after the desk is laid. Then come five
short questions, and one small job goes to a helper. To undo it all, follow
`.claude/kit-undo/UNDO.md`.

You type a command in the conversation, with a slash in front. Seven come with the kit. You may
also say what you want in your own words.

| Command | What it does |
| --- | --- |
| `/desk-begin` | takes the desk in a new session and goes on from the files |
| `/desk-order` | writes an order for a helper and sends it out |
| `/desk-collect` | takes in what a helper brought, after a look at the thing itself |
| `/desk-decide` | writes your decision down, word for word |
| `/desk-status` | shows on one screen where the work stands and what waits for you |
| `/desk-handover` | writes the card for the next session |
| `/desk-daily-look` | looks once a day at the work, and at what repeats or was refused |

If your folder had no `.claude/skills` before, a new command may be missed the first time. Type it
again, or type `/reload-skills`. To come back tomorrow, open a terminal in the same folder, type
`claude`, and then `/desk-begin`.

The status line is one line under the conversation. Ours shows how full the conversation is, and
how much of your allowance is used where Claude Code says it.

The working files hold your words and your plans. In a git project Claude shows you the lines for
`.gitignore` that keep them out of it. In a public project, never commit them: the list stands at
the end of [system/README.md](../system/README.md).

Which helper for which job:

Claude starts the helpers, not you. You may start a background session yourself, in the terminal.

| Job | Helper | What it costs your conversation |
| --- | --- | --- |
| one short job | a subagent (the Agent tool) | its answer, so ask for a short one |
| a long job | a background session, `claude --bg`, seen with `claude agents` | only what you read of it. It runs unattended, so it needs your yes. In a git project it works in its own copy, and may commit and push that copy unless the order says no |
| two jobs in the same code | one after the other, or each a subagent in its own worktree (a second copy of a git project) | both answers. A worktree starts from saved work, usually the main branch, without your unfinished changes or the desk files, so its helper is given the full path of the order |

Every helper also uses your allowance.
