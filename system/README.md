# The folders and the graphs

This part of the kit adds a plain folder layout for a desk and six pictures built directly from the files in it. The file shapes are defined once in [FORMS.md](FORMS.md). Short folder notes sit in [folders/](folders/). Six more small programs stand in [SYSTEMS.md](SYSTEMS.md).

## The folders

Run `make-folders.cjs` in your desk folder (or pass `--desk FOLDER`) to lay out twelve folders: `orders/`, `done/`, `letters/`, `rulings/`, `waiting-for-you/`, `memory/` (with an empty `INDEX.md`), `state/` (with an empty `LOG.md`), `handover/`, `managers/`, `reports/`, `tools/` and `archive/`. Each gets a short `README.md`. The program never overwrites an existing file. Use `--dry-run` to preview first. It does not create `KEEP.md`, `RULINGS.md` or `DECISIONS.md`; [START-HERE.md](../START-HERE.md) makes those from [templates/](../templates/).

## The graphs

Run `graphs.cjs` to build six views from the desk files, never drawn by hand:

1. `who-does-what.md`: the person, the orchestrator, the managers, and helpers or readers with open orders.
2. `job-path.md`: one job from word to proof (`--order 0007`), or the last ten jobs without a number.
3. `folders.md`: file counts across the twelve folders and the oldest open item in each.
4. `waiting.md`: what waits for the person (`DECISIONS.md`), a helper, a reader or another order.
5. `week.md`: the week with its packages, showing what is due, done or late.
6. `context.md`: conversation and allowance readings over time from `state/context.jsonl`.

## How to build and look at them

```text
node ../claude-starter-kit/system/make-folders.cjs
node ../claude-starter-kit/system/graphs.cjs
```

Try the invented 2030 flower shop in [example/](example/) to see every form and picture at once.

Each file in `reports/graphs/` is a Mermaid page that GitHub renders on its own. One offline page, `reports/board.html`, shows all six pictures as inline SVG with matching tables, light and dark modes, and a layout for a phone, where a picture slides sideways inside its card. Open it directly in any browser.

Nobody needs all of this. Start with the rung that matches your work in [LADDER.md](../LADDER.md) and keep only the folders and pictures you actually read.

In a public project, do not commit `reports/`, `orders/`, `done/`, `letters/`, `rulings/`, `waiting-for-you/`, `memory/`, `state/`, `handover/`, `managers/`, `archive/`, `KEEP.md`, `RULINGS.md`, `DECISIONS.md`, `.claude/private-folders.txt`, `.claude/keep-backups/`, `.claude/kit-undo/` or `.claude/settings.local.json`.
