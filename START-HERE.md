# Start here

Open Claude Code in the folder you want to work in, and paste the whole box. The box tells Claude
to show you each file and wait for your yes. Claude Code itself may not stop to ask: new versions
start in a mode in which a second program lets ordinary steps through. If you want to allow each
step yourself, start it with `claude --permission-mode default`.

If you use Claude only as a chat, on the web or on a phone, use [APP.md](APP.md).
Never opened Claude Code before? Read [the first time](#the-first-time) first.

```text
Set up the claude-starter-kit in this folder. Work in this order, and stop where a step says stop.
1. Get the kit. If a folder named claude-starter-kit sits beside this one, use it. If not, clone https://github.com/ElendsDad/claude-starter-kit into a folder beside this one. If git is missing or refused, stop and ask me to put the kit there myself. Read README.md, START-HERE.md and everything in templates and claude before you write anything.
2. Check the computer. Run node --version and claude --version. The guards need Node.js, and Claude Code 2.1.295 or later. If one is missing or older, tell me, and switch on no hook.
3. Look at what is here: CLAUDE.md, CLAUDE.local.md, AGENTS.md, KEEP.md and the .claude folder. Never overwrite a file or a hook. Where one exists, show me only what you would add, and copy the old file into .claude/kit-undo before you change it.
4. Ask me these five questions, one at a time, and wait for each answer.
a. What is the work?
b. What must never happen without your word?
c. Which folders are private?
d. Which accounts may Claude write with?
e. Where do your decisions live?
5. Write CLAUDE.md, KEEP.md, RULINGS.md and DECISIONS.md from the templates and my answers. Show me the whole text of each file and wait for my yes before you write it. If there is an AGENTS.md that CLAUDE.md does not take in yet, tell me before you write: "This project has an AGENTS.md. Where there is a CLAUDE.md, Claude Code reads only that. I take AGENTS.md into it by one line." The line is @AGENTS.md, at the top of CLAUDE.md.
6. Copy the hooks folder into .claude/hooks. Write my private folders into .claude/private-folders.txt. Show me the three hook files and say in plain words what each does.
7. Show me what you would put into two files. Into .claude/settings.json go the hooks from claude/settings.json. Into .claude/settings.local.json go a Read and an Edit deny rule for each private folder, because these rules name the folders and that file is yours alone. A folder in the project is written Read(./name/**), and a full path starts with two slashes; on Windows C:\Users\you\name is written //c/Users/you/name/**. Keep what is there. Write both after my yes. In a git repository, make sure that git ignores settings.local.json.
8. Run the three self-tests in .claude/hooks. Then run each with --plant, which must fail. If a test is not green without --plant, tell me. If all it says is that a private name stands in a shared file, show me the line and take the name out after my yes. Otherwise take the new hooks out of settings.json again.
9. Prove the guard live. Make a folder kit-check with one harmless file, add it to the private list, try to read the file, and show me the refusal. Then take the line off the list with your file tool, and after that remove the folder.
10. Ask me to type /compact. Then show me the new file in .claude/keep-backups, and tell me what you were shown from KEEP.md.
11. Write .claude/kit-undo/UNDO.md with your file tool, not a shell command, which the guard refuses if it mentions a private folder. List every file you made or changed and how to take each back, the lines in the two settings files first. Then tell me what is not done.
If anything refuses you, stop that step and tell me. Do not go round it.
```

## The first time

1. **Claude Code.** Install it as its [own page](https://code.claude.com/docs/en/quickstart) says.
   That page also links a guide for people who have never used a terminal, the window where you
   type commands.
2. **Node.js.** Take the installer from [nodejs.org](https://nodejs.org/en/download). Then open a
   new terminal: `node --version` should answer with a number.
3. **A folder.** Make one for your work, for example `my-desk` in your home folder. In the terminal
   type `cd my-desk`, then `claude`. Sign in when it asks. It also asks whether you trust the folder:
   say yes to your own. The answer that is marked first may be the one that closes the program, so
   move to yes with the arrow keys before you press Enter. Then paste the box.
4. **The kit without git.** Git is a program that fetches a project and keeps its versions. If you
   do not have it, open the kit's page on GitHub, press **Code**, then **Download ZIP**. Unpack it,
   name the folder `claude-starter-kit`, and put it beside your folder, not inside.

The address of a folder is called its path. When Claude shows you one, compare it with the folder
you mean before you say yes. If you do not understand something it shows you, ask what it does and
what it could break.

## What you are switching on

Three guards. Claude Code calls such a program a hook and runs it by itself. Each is one file in
`claude/hooks`, short enough to read first. `KEEP.md`, the keep file, is your short list of open
work. A long conversation gets shortened to a summary, on its own or when you type `/compact`.

| Program | When it runs | What it does |
| --- | --- | --- |
| `private-guard.cjs` | before every tool call | refuses a call that goes into a folder on your list |
| `keep-save.cjs` | before the conversation is shortened | keeps a dated copy of `KEEP.md`, the newest 20 |
| `keep-show.cjs` | at the start, and after a shortening | shows Claude `KEEP.md` again |

Hooks run with your own rights: they can do on this computer what you can do. Read them before you
say yes. If you do not read code, ask somebody who does, or say no to the hooks and keep the files.

The deny rules in step 7 are Claude Code's own setting that forbids reading and editing those
folders. An ordinary search from above a folder can get past the private folder guard: see
[what it cannot stop](README.md#what-the-guard-cannot-stop).

If anybody else can see your project, do not commit (save into its shared history) `KEEP.md`,
`RULINGS.md`, `DECISIONS.md`, `.claude/private-folders.txt`, `.claude/settings.local.json`, `.claude/keep-backups` or
`.claude/kit-undo`. If others work in it, keep the hooks in `.claude/settings.json` out of it too:
on a computer without your list the guard refuses every call.

## Why it needs Node.js

The question was what a person on a Mac, on Linux and on Windows surely has. The honest answer
is nothing but Claude Code itself, and its usual installer brings no language with it. Windows may
have no Bash, and a Mac may have no Python. So the kit asks for one thing, Node.js, and runs the
same files on all three. This kit was tried on Linux, and its self-tests on a Mac too. Try them on your own machine.

## When something is wrong

If Node.js goes missing, or the guard crashes, every tool call is refused until you mend it. That
is meant: a guard that fails should not leave the door open.

To get out, close Claude Code and rename `.claude/settings.json` in your folder to
`settings-off.json`. That switches off everything in that file, the guards too. The deny rules
stay, because they are in the other file. Open Claude Code again, let it find the cause, then close
it and give the file its name back. A Mac hides folders that begin with a dot: in the Finder press
Command, Shift and the full stop together. If you know the format, taking out the `PreToolUse`
block is enough.

A Claude Code older than 2.1.295 lets the call through instead, which is why step 2 looks first.

A settings file with a typing mistake in it is skipped, hooks and all. Claude Code shows that when
you open a session, and
`claude doctor`, typed in the terminal, lists it. A run without a conversation (`claude -p`) goes
on without a stop. So after you edit the file, ask Claude to run the three self-tests again.

## To undo all of it

Follow `.claude/kit-undo/UNDO.md`. By hand: first take the three hook blocks out of
`.claude/settings.json` and the deny rules out of `.claude/settings.local.json`, and only then delete
the files the kit made. In the other order the guard loses its list and refuses every call. Your own
old files are in `.claude/kit-undo`.
