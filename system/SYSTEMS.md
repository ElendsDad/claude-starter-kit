# Six small systems

A beginner needs `waiting.cjs` and `letters.cjs` at most. Nobody needs all six. Add a program only when its list outgrows hand edits.

Each program is one Node.js file with no packages, runs on Linux, macOS, and Windows, follows [FORMS.md](FORMS.md), touches nothing outside `--desk`, and sends nothing. Each exits 0 when all is well, 1 when the answer is no or something is wrong, and 2 when it could not read or look. Run them from your desk folder, with the kit in the folder beside it. Pass `--help` for five lines on what it does and never does. Each has a matching `.selftest.cjs` that runs in a throwaway folder and must fail with `--plant`.

## 1. waiting.cjs

Keeps `DECISIONS.md` without touching hand-written text. `list` puts late and heavy items first with the sum of minutes. `answered` removes an item, moves its exact text to `archive/`, and reminds you to write your words into `RULINGS.md` yourself.

Skip it when you have one or two open questions a week.

Run:

```text
node ../claude-starter-kit/system/waiting.cjs list
```

Real output:

```text
All well: 2 waiting, 35 minutes total (1 late).
```

## 2. letters.cjs

Keeps numbered notes between sessions in `letters/`. `new` reads text from `--file` or standard input, never from the command line, and gives concurrent writers distinct numbers. `read` marks a letter read. `waiting` shows letters needing an answer with none yet.

Skip it when you work in one session at a time.

Run:

```text
node ../claude-starter-kit/system/letters.cjs waiting
```

Real output:

```text
All well: 1 letter(s) waiting for an answer.
```

## 3. queue.cjs

Lists waiting orders from `orders/`: ready orders first, then due day, then number. It names missing dependencies and cycles. `next` asks `gate.cjs` and prints the next ready order. It starts nothing itself.

Skip it when you hand out one helper order at a time.

Run:

```text
node ../claude-starter-kit/system/queue.cjs list
```

Real output:

```text
All well: 2 waiting (1 ready, 1 blocked).
```

## 4. gate.cjs

Checks before a start whether the computer and weekly allowance are free enough. It samples Node.js processor counters, checks free memory, reads `state/gate-limits.json` (or defaults), and checks `state/context.jsonl` if updated in the last hour. If the processor or the memory cannot be measured, the answer is unknown, never yes. If nobody knows the allowance, the line says so and the other two decide. It writes `state/gate.json` and exits 0 for yes, 1 for no, or 2 for unknown. A no is the answer: wait rather than forcing a start.

Skip it when you run one light session on a quiet machine.

Run:

```text
node ../claude-starter-kit/system/gate.cjs
```

Real output:

```text
All well: gate yes (cpu 74.8%, memory 48.6%, week 32%).
```

## 5. watch.cjs

Watches `letters/`, `orders/`, `DECISIONS.md`, and `state/gate.json` so a program waits instead of the model. It prints one line only when a decision is needed, remembers old events across restarts, refuses a second watcher on the same desk, recovers after a killed watcher, writes `state/watch.json`, and exits after `--for` seconds. `watch.cjs --check` exits 1 when `state/watch.json` is missing or stale.

In Claude Code, start `watch.cjs` with the `Monitor` tool. Each stdout line wakes the session. On Windows that tool is there only when Git for Windows is installed. Without it, run `watch.cjs --for 0` between turns. Because Claude Code caps a `Monitor` watch at 30 minutes (10 minutes in `-p` runs), `watch.cjs` defaults to 1500 seconds (25 minutes) and prints a closing line so Claude can start it again.

Skip it when you check the desk yourself between turns.

Run:

```text
node ../claude-starter-kit/system/watch.cjs --for 1500
```

Real output:

```text
WAKE letter 0001 needs answer: baker -> orchestrator (oven hours)
```

## 6. tools-list.cjs

Reads programs in `tools/` as plain text and writes a table into `tools/TOOLS.md` with each name, first help line, self-test status, and last pass time. The table stands between two marked lines. What you or Claude wrote around it stays, and a line written inside it is moved below it. It runs self-tests only with `--test`.

Skip it when you have fewer than five scripts in `tools/`.

Run:

```text
node ../claude-starter-kit/system/tools-list.cjs
```

Real output:

```text
All well: wrote tools/TOOLS.md with 2 tool(s).
```
