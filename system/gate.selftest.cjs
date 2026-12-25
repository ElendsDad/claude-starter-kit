// Self-test of gate.cjs: node gate.selftest.cjs
// With --plant it must FAIL.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
let failed = 0;
process.exitCode = 1; // red until the last line says otherwise

function check(what, ok, detail) {
  if (!ok) failed++;
  console.log((ok ? "  ok    " : "  FAIL  ") + what + (!ok && detail ? " (" + detail + ")" : ""));
}

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-gate-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "limits.json"), '{"maxCpu":100}\n');

const realProg = path.join(__dirname, "gate.cjs");
const prog = planted ? path.join(root, "planted-gate.cjs") : realProg;
if (planted) fs.writeFileSync(prog, "process.exit(0);\n");

function run(args, cwd = desk) {
  return spawnSync(process.execPath, [prog, "--desk", cwd, ...args], { encoding: "utf8" });
}

function runAsync(args, cwd = desk) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [prog, "--desk", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.on("close", (status) => resolve({ status, stdout }));
  });
}

async function main() {
  console.log("gate.cjs self-test");

  // 1. --help five lines
  let out = run(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // The answer of macOS is read right, and an answer nobody can read is an error, not a number
  if (!planted) {
    const { readMacMemory, measureMemory } = require(realProg);
    const mac = readMacMemory("The system has 8589934592 (524288 pages with a page size of 16384).\nSystem-wide memory free percentage: 66%\n");
    check("the memory answer of macOS: 66 percent free is 34 percent used", mac.memory === 34, JSON.stringify(mac));
    check("an answer of macOS without a number is an error", Boolean(readMacMemory("").err) && Boolean(readMacMemory("free percentage: 900%").err));
    const real = measureMemory();
    check("the memory of this computer can be measured", typeof real.memory === "number" && real.memory > 0 && real.memory < 100, JSON.stringify(real));
  }

  // 2. status on empty desk says nothing there
  out = run(["status"]);
  check("status on empty desk says nothing there", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. With generous limits and no context.jsonl -> yes, says allowance unknown, writes state/gate.json
  fs.mkdirSync(path.join(desk, "state"), { recursive: true });
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: 101, maxMemory: 101, maxWeek: 85, sampleMs: 100 }) + "\r\n");
  out = run(["--now", "2030-03-04T23:59:30-08:00"]);
  const gateJsonPath = path.join(desk, "state", "gate.json");
  const rec = fs.existsSync(gateJsonPath) ? JSON.parse(fs.readFileSync(gateJsonPath, "utf8")) : null;
  check("yes when under limits, reports allowance unknown, writes state/gate.json",
    out.status === 0 && /all well: gate yes/i.test(out.stdout) && /allowance unknown/i.test(out.stdout) &&
    rec && rec.answer === "yes" && rec.week === null && typeof rec.cpu === "number" && typeof rec.memory === "number",
    out.stdout.trim());

  // 4. Clock around midnight + CRLF + accent, pipe, quote in context.jsonl:
  // Line written at 2030-03-04T23:59:30-08:00 is fresh at 2030-03-05T00:30:00-08:00 (30.5 min later)
  const ctxLine = JSON.stringify({
    time: "2030-03-04T23:59:30-08:00",
    session: 'café "A | B"',
    percent: 40,
    fiveHour: 25,
    week: 92,
  }) + "\r\n";
  fs.writeFileSync(path.join(desk, "state", "context.jsonl"), ctxLine);

  out = run(["--now", "2030-03-05T00:30:00-08:00"]);
  check("high weekly allowance within last hour across midnight gives no (exit 1)",
    out.status === 1 && /gate no/i.test(out.stdout) && /week 92%/.test(out.stdout),
    out.stdout.trim());

  // At 2030-03-05T01:05:00-08:00 (>60 min later), that line is stale -> week null, allowance unknown -> yes
  out = run(["--now", "2030-03-05T01:05:00-08:00"]);
  check("stale context.jsonl line (>1h after midnight) is ignored and allowance is unknown",
    out.status === 0 && /allowance unknown/i.test(out.stdout),
    out.stdout.trim());

  // 5. Tight CPU limit forces no (exit 1)
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: -1, maxMemory: 101, maxWeek: 85, sampleMs: 100 }));
  out = run(["--now", "2030-03-05T01:05:00-08:00"]);
  check("tight CPU limit returns exit 1 (no)", out.status === 1 && /gate no/i.test(out.stdout), out.stdout.trim());

  // 6. Two gate runs at the same moment produce valid JSON
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: 101, maxMemory: 101, maxWeek: 85, sampleMs: 120 }));
  const [r1, r2] = await Promise.all([
    runAsync(["--now", "2030-03-05T01:06:00-08:00"]),
    runAsync(["--now", "2030-03-05T01:06:00-08:00"]),
  ]);
  let validAfter = false;
  try { validAfter = JSON.parse(fs.readFileSync(gateJsonPath, "utf8")).answer === "yes"; } catch { validAfter = false; }
  check("two concurrent gate runs both succeed and leave valid state/gate.json",
    r1.status === 0 && r2.status === 0 && validAfter);

  // 7. Half-written context.jsonl -> unknown (exit 2), never yes
  fs.writeFileSync(path.join(desk, "state", "context.jsonl"), '{"time":"2030-03-05T01:05:00-08:00","week":');
  out = run(["--now", "2030-03-05T01:06:00-08:00"]);
  check("half-written context.jsonl gives unknown (exit 2), never yes",
    out.status === 2 && /could not read|unknown/i.test(out.stdout),
    out.stdout.trim());

  // 8. Broken gate-limits.json (broken head / non-JSON) -> unknown (exit 2)
  fs.unlinkSync(path.join(desk, "state", "context.jsonl"));
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), "---\nbroken head not json\n");
  out = run(["--sample-ms", "100"]);
  check("broken gate-limits.json gives unknown (exit 2)", out.status === 2 && /could not read|unknown/i.test(out.stdout), out.stdout.trim());

  // 9. Symlink outside desk is refused -> exit 2
  const deskLink = path.join(root, "desk-link");
  fs.mkdirSync(path.join(deskLink, "state"), { recursive: true });
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "limits.json"), path.join(deskLink, "state", "gate-limits.json")); } catch { linked = false; }
  if (linked) {
    out = run(["--sample-ms", "100"], deskLink);
    check("symlink gate-limits.json outside desk gives exit 2", out.status === 2 && /outside|unknown/i.test(out.stdout), out.stdout.trim());
  } else {
    console.log("  skip  platform did not allow symlink");
  }

  // 10. Unreadable state/ folder -> exit 2
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    const stDir = path.join(deskLocked, "state");
    fs.mkdirSync(stDir, { recursive: true });
    fs.chmodSync(stDir, 0o000);
    try {
      out = run(["--sample-ms", "100"], deskLocked);
      check("unreadable state/ folder returns exit 2", out.status === 2 && /could not read|unknown/i.test(out.stdout), out.stdout.trim());
    } finally {
      fs.chmodSync(stDir, 0o755);
    }
  } else {
    console.log("  skip  chmod 000 check skipped on win32 or root");
  }
}

main().finally(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log("gate.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
