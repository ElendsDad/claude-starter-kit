// Tries context-line.cjs in a throwaway folder. Run it: node context-line.selftest.cjs
// With --plant it breaks a copy of the program on purpose, and must then fail.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "line check "));
let program = path.join(__dirname, "context-line.cjs");
let failed = 0;

// Each pair: a line of the program, and the fault put in its place.
const FAULTS = [
  ["Math.round(v) : null;", "Math.round(v) : 0;"],
  ["if (changed) {", "if (true) {"],
  ["(data.workspace || {}).project_dir || ", ""],
  ["(text && !text.endsWith(\"\\n\") ? \"\\n\" : \"\") + ", ""],
  ["} catch { parts.push(\"(not saved)\"); }", "} catch { throw new Error(); }"],
];
if (planted) {
  let text = fs.readFileSync(program, "utf8").replace(/\r\n/g, "\n");
  for (const [good, fault] of FAULTS) {
    if (!text.includes(good)) {
      console.log("PLANT BROKEN: the program no longer has this line: " + good);
      process.exit(0); // --plant must fail, so a broken plant shows
    }
    text = text.split(good).join(fault);
  }
  program = path.join(root, "context-line.cjs");
  fs.writeFileSync(program, text);
}

function check(what, ok) {
  if (!ok) failed++;
  console.log((ok ? "  ok    " : "  FAIL  ") + what);
}
const run = (input, args = [], cwd = root) => {
  const r = spawnSync(process.execPath, [program, ...args], { cwd, input: typeof input === "string" ? input : JSON.stringify(input), encoding: "utf8" });
  return { code: r.status, out: r.stdout.trim() };
};
const desk = path.join(root, "my desk");
const inside = path.join(desk, "sub");
fs.mkdirSync(inside, { recursive: true });
const rows = () => {
  try { return fs.readFileSync(path.join(desk, "state", "context.jsonl"), "utf8").trim().split("\n").map((l) => JSON.parse(l)); }
  catch { return []; }
};
const give = (percent, more) => ({ session_id: "s1", workspace: { project_dir: desk }, context_window: { used_percentage: percent }, ...more });

let r = run(give(null), [], inside);
check("nothing known yet: a question mark, and no row", r.code === 0 && r.out === "context ?" && rows().length === 0);
r = run(give(41.6, { rate_limits: { five_hour: { used_percentage: 23.5 }, seven_day: { used_percentage: 41.2 } } }), [], inside);
check("one short line with all three", r.out === "context 42% | 5 hours 24% | week 41%");
check("the row goes to the desk the session started in", rows().length === 1 && rows()[0].percent === 42 && rows()[0].week === 41);
run(give(42, { rate_limits: { five_hour: { used_percentage: 24 }, seven_day: { used_percentage: 41 } } }));
check("the same numbers add no row", rows().length === 1);
r = run(give(43));
check("a missing allowance is null, never 0", rows().length === 2 && rows()[1].fiveHour === null && rows()[1].week === null && !r.out.includes("week"));
check("seventy says to write the card", run(give(70)).out.includes("write the card"));
check("ninety says to hand over", run(give(91)).out.includes("hand over now"));
fs.mkdirSync(path.join(desk, "state"), { recursive: true });
fs.appendFileSync(path.join(desk, "state", "context.jsonl"), "{\"time\":\"cut");
run(give(92));
const kept = fs.existsSync(path.join(desk, "state", "context.jsonl")) ? fs.readFileSync(path.join(desk, "state", "context.jsonl"), "utf8") : "";
check("a cut line does not swallow the next row", kept.includes("cut\n{\"time\""));
r = run("not json");
check("input it cannot read says UNREADABLE and ends with 2", r.code === 2 && r.out === "context UNREADABLE");
const blocked = path.join(root, "blocked");
fs.mkdirSync(blocked);
fs.writeFileSync(path.join(blocked, "state"), "a file where the folder should be");
r = run(give(50), ["--desk", blocked]);
check("a folder it cannot write: the line still shows", r.code === 0 && r.out === "context 50% | (not saved)");
r = run("", ["--help"]);
check("help is five lines", r.code === 0 && r.out.split("\n").length === 5);

fs.rmSync(root, { recursive: true, force: true });
console.log(failed ? failed + " check(s) failed." : "All checks passed.");
process.exit(failed ? 1 : 0);
