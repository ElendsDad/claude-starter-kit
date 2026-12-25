// Do all programs of this folder fit together? node together.selftest.cjs
// With --plant it must FAIL.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

let failed = 0;
process.exitCode = 1; // red until the last line says otherwise
function check(what, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? "  ok    " : "  FAIL  ") + what + (!ok && detail ? " (" + detail.trim().slice(0, 300) + ")" : ""));
}

const desk = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-together-")));
const NOW = "2030-03-04T09:00:00-08:00";
function run(prog, args = [], input) {
  const file = path.isAbsolute(prog) ? prog : path.join(__dirname, prog);
  const r = spawnSync(process.execPath, [file, "--desk", desk, ...args], { encoding: "utf8", input });
  return { code: r.status, out: (r.stdout || "") + (r.stderr || "") };
}
const well = (r) => r.code === 0 && !/could not read|unreadable: [1-9]/i.test(r.out);

console.log("together self-test");
let r = run("make-folders.cjs");
check("the folders are made", r.code === 0, r.out);
// Generous limits, so that a busy computer does not decide this test.
fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: 101, maxMemory: 101, sampleMs: 100 }));
if (process.argv.includes("--plant")) fs.writeFileSync(path.join(desk, "letters", "0001-broken.md"), "---\nid: 0001\n");

for (const [prog, args] of [["waiting.cjs", ["list"]], ["letters.cjs", ["waiting"]], ["queue.cjs", ["list"]], ["gate.cjs", []], ["graphs.cjs", []], ["tools-list.cjs", []], ["watch.cjs", ["--for", "0"]]]) {
  r = run(prog, args);
  check(prog + " finds nothing broken on a fresh desk", well(r), r.out);
}

r = run("letters.cjs", ["new", "--from", "baker", "--to", "orchestrator", "--about", "oven hours", "--needs", "answer", "--now", NOW], "Which hours?\n");
check("a letter can be written", r.code === 0, r.out);
fs.writeFileSync(path.join(desk, "orders", "0001-loaf-labels.md"),
  "---\nid: 0001\ntitle: Check loaf labels\nfor: helper\nby: baker\nstate: waiting\nafter: \ncreated: " + NOW + "\nout: \nback: \nlooked: \npackage: spring\nday: 2030-03-05\nword: \nproof: \n---\n\nCompare ten labels.\n");
fs.writeFileSync(path.join(desk, "DECISIONS.md"),
  "# Waiting for you\n\n## Window sign\n\n- Question: Blue or green?\n- Options: blue, green\n- I would pick: blue\n- What waits: the painter\n- Minutes: 5\n- Day: 2030-03-10\n- Since: 2030-03-04\n");
r = run("letters.cjs", ["waiting"]);
check("the letter waits for an answer", well(r) && /1 letter/.test(r.out), r.out);
r = run("queue.cjs", ["next", "--now", NOW]);
check("the queue asks the gate and names the order", well(r) && /next is 0001/.test(r.out), r.out);
r = run("waiting.cjs", ["list"]);
check("the decision waits", well(r) && /1 waiting/.test(r.out), r.out);
r = run("watch.cjs", ["--for", "0", "--now", NOW]);
check("the watcher tells of the letter, once", well(r) && /WAKE letter 0001/.test(r.out) && !/WAKE letter/.test(run("watch.cjs", ["--for", "0", "--now", NOW]).out), r.out);
r = run("graphs.cjs", ["--now", "2030-03-04"]);
const board = fs.readFileSync(path.join(desk, "reports", "board.html"), "utf8");
check("the board shows the order and the decision, and nothing unreadable", well(r) && board.includes("loaf labels") && board.includes("Window sign") && board.includes("Unreadable: 0"), r.out);

// The orchestrator's program lies beside this file on a desk, and in its own folder in the kit.
const deskProgram = [path.join(__dirname, "desk.cjs"), path.join(__dirname, "..", "orchestrator", "tools", "desk.cjs")].find((f) => fs.existsSync(f));
if (!deskProgram) console.log("  desk.cjs is not here, so its round is left out.");
else {
  const step = (what, args, input, ok) => { const s = run(deskProgram, args, input); check(what, s.code === 0 && ok.test(s.out), s.out); };
  step("desk.cjs reads the order the queue read", ["status"], "", /OPEN ORDERS: 1[\s\S]*Check loaf labels/);
  step("desk.cjs takes the next number", ["new", "order", "--title", "Count the tins", "--text-file", "-"], "GOAL: count the tins\n", /Order 0002 is written/);
  r = run("queue.cjs", ["list"]);
  check("the queue reads what desk.cjs wrote", well(r) && /Count the tins/.test(r.out), r.out);
  step("the order goes out", ["out", "0002"], "", /0002 is out/);
  step("the order comes back", ["back", "0002", "--answer-file", "-"], "There are twelve tins.\n", /0002 is back/);
  step("the order is done after a look", ["looked", "0002", "--proof", "opened the shelf list and counted 12 rows"], "", /0002 is done/);
  step("a card is written", ["card", "--text-file", "-"], "## Now\nthe labels\n## Limits\nspend nothing\n## On hold and why\nnothing\n## Promised\nnothing\n", /Card 0001 is written/);
  step("the desk names the waiting card", ["status"], "", /CARD 0001 waits for the next session/);
  r = run("graphs.cjs", ["--now", "2030-03-04"]);
  check("the board reads all of it", well(r) && fs.readFileSync(path.join(desk, "reports", "board.html"), "utf8").includes("Unreadable: 0"), r.out);
}

// A question written outside the form: every program must say so, none may say "nothing waits".
fs.writeFileSync(path.join(desk, "DECISIONS.md"), "# Waiting for you\n\nOne list.\n\n1. Which oven goes first?\n\n## Flour\n\nRye or wheat?\n");
const missed = [["waiting.cjs", ["list"]], ["graphs.cjs", []], ["watch.cjs", ["--for", "0"]]].concat(deskProgram ? [[deskProgram, ["status"]]] : []);
for (const [prog, args] of missed) {
  r = run(prog, args.concat(prog === deskProgram ? [] : ["--now", NOW]));
  check(path.basename(prog) + " tells of a question outside the form", r.code !== 2 && (prog === "graphs.cjs" ? /unreadable: 1/i.test(r.out) : /DECISIONS\.md/.test(r.out)) && !/All well|Nothing there/.test(r.out), r.out);
}

fs.rmSync(desk, { recursive: true, force: true });
if (process.argv.includes("--plant")) console.log("This run had a planted fault, so it must FAIL.");
console.log("together" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
process.exitCode = failed ? 1 : 0;
