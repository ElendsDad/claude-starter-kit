// Self-test of watch.cjs: node watch.selftest.cjs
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

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-watch-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "escape.md"), "---\nid: 0009\nfrom: a\nto: b\nneeds: answer\n---\nOutside\n");

const realProg = path.join(__dirname, "watch.cjs");
const prog = planted ? path.join(root, "planted-watch.cjs") : realProg;
if (planted) fs.writeFileSync(prog, "process.exit(0);\n");

function runSync(args, cwd = desk) {
  return spawnSync(process.execPath, [prog, "--desk", cwd, ...args], { encoding: "utf8" });
}

function waitMs(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function waitFor(fn, child, timeoutMs = 4000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    if (fn()) return true;
    if (child && child.exitCode !== null) return false;
    await waitMs(40);
  }
  return false;
}

async function main() {
  console.log("watch.cjs self-test");

  // 1. --help five lines
  let out = runSync(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // 2. --check on empty desk says nothing there and exits 1
  out = runSync(["--check"]);
  check("--check on empty desk says nothing there and exits 1", out.status === 1 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. Start watcher, verify state/watch.json and --check all well, refuse second watcher
  fs.mkdirSync(path.join(desk, "letters"), { recursive: true });
  fs.mkdirSync(path.join(desk, "orders"), { recursive: true });
  const child1 = spawn(process.execPath, [prog, "--desk", desk, "--every", "0.1", "--for", "15"], {
    stdio: ["ignore", "pipe", "pipe"],
  });
  let out1 = "";
  child1.stdout.on("data", (d) => { out1 += d.toString(); });
  const closed1 = new Promise((r) => child1.on("close", r)); // taken now: a watcher that ends early must not hang the test

  const started = await waitFor(() => fs.existsSync(path.join(desk, "state", "watch.json")), child1);
  check("watcher creates state/watch.json", started);

  out = runSync(["--check", "--max-age", "30"]);
  check("--check reports all well while watcher runs", out.status === 0 && /all well/i.test(out.stdout), out.stdout.trim());

  // Second watcher on same desk must refuse to start
  out = runSync(["--every", "0.1", "--for", "5"]);
  check("second watcher on same desk refuses to start (exit 1)", out.status === 1 && /refused/i.test(out.stdout), out.stdout.trim());

  // 4. Drop a letter needing answer (with CRLF, accent, pipe, quote) -> prints ONE line
  const letterText = [
    "---",
    "id: 0001",
    "from: café",
    "to: baker",
    "time: 2030-03-04T23:55:00-08:00",
    "needs: answer",
    'about: hours "A | B"',
    "read: ",
    "answers: ",
    "---",
    "",
    "Which hours?",
  ].join("\r\n");
  fs.writeFileSync(path.join(desk, "letters", "0001-cafe-baker-hours.md"), letterText);
  const gotLetter = await waitFor(() => out1.includes("WAKE letter 0001 needs answer"), child1);
  check("dropping a letter prints one wake line with accent, pipe, quote",
    gotLetter && out1.includes('café -> baker (hours "A | B")'),
    out1.trim());

  // Drop a back order -> prints ONE line
  fs.writeFileSync(path.join(desk, "orders", "0002-bake.md"),
    "---\nid: 0002\ntitle: Check oven\nstate: back\nback: 2030-03-04T23:58:00-08:00\n---\n\nText\n");
  const gotOrder = await waitFor(() => out1.includes("WAKE order 0002 came back"), child1);
  check("order coming back prints one wake line", gotOrder, out1.trim());

  // Person writes an answer in DECISIONS.md -> prints ONE line
  fs.writeFileSync(path.join(desk, "DECISIONS.md"),
    "## Bakery sign\r\n\r\n- Question: Blue or green?\r\n- Day: 2030-03-05\r\n- Answer: Use blue.\r\n");
  const gotAnswer = await waitFor(() => out1.includes('WAKE person answered "Bakery sign"'), child1);
  check("person answer in DECISIONS.md prints one wake line", gotAnswer, out1.trim());

  // 5. Hard kill watcher (SIGKILL), then start a new one -> killed watcher does not block, old things NOT told again
  if (child1.exitCode === null && child1.signalCode === null) child1.kill("SIGKILL");
  await closed1;

  // Restart with --for 0.35 -> ends by itself with end line, and does NOT repeat 0001 / 0002 / Bakery sign!
  out = runSync(["--every", "0.1", "--for", "0.35", "--now", "2030-03-04T23:59:30-08:00"]);
  check("after hard kill, next watcher starts, does not repeat old events, and ends by itself",
    out.status === 0 &&
    !out.stdout.includes("WAKE letter 0001") &&
    !out.stdout.includes("WAKE order 0002") &&
    !out.stdout.includes('WAKE person answered "Bakery sign"') &&
    /Watch ended after 0\.35s/.test(out.stdout),
    out.stdout.trim());

  // 6. Clock around midnight: 2030-03-04T23:59:30-08:00 -> day 2030-03-05 has NOT come yet;
  // at 2030-03-05T00:00:30-08:00 -> day 2030-03-05 HAS come!
  out = runSync(["--every", "0.1", "--for", "0", "--now", "2030-03-05T00:00:30-08:00"]);
  check("crossing midnight wakes on decision day 2030-03-05",
    out.status === 0 && /WAKE day has come: decision "Bakery sign" due 2030-03-05/.test(out.stdout),
    out.stdout.trim());

  // 7. --check detects stale watch.json (10 minutes old) -> exit 1
  out = runSync(["--check", "--max-age", "60", "--now", "2030-03-05T00:10:30-08:00"]);
  check("--check reports stale watcher with exit 1", out.status === 1 && /stale/i.test(out.stdout), out.stdout.trim());

  // 8. Half-written watch.json -> --check reports could not read (exit 2)
  const deskHalf = path.join(root, "desk-half");
  fs.mkdirSync(path.join(deskHalf, "state"), { recursive: true });
  fs.writeFileSync(path.join(deskHalf, "state", "watch.json"), '{"looked":"2030');
  out = runSync(["--check"], deskHalf);
  check("half-written watch.json returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // 9. Broken head in letters/ and symlink outside desk increment unreadable and report could not read
  const deskBad = path.join(root, "desk-bad");
  fs.mkdirSync(path.join(deskBad, "letters"), { recursive: true });
  fs.writeFileSync(path.join(deskBad, "letters", "0001-broken.md"), "---\nid: 0001\nfrom: a\n");
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "escape.md"), path.join(deskBad, "letters", "0002-link.md")); } catch { linked = false; }
  out = runSync(["--every", "0.1", "--for", "0"], deskBad);
  const wj = fs.existsSync(path.join(deskBad, "state", "watch.json"))
    ? JSON.parse(fs.readFileSync(path.join(deskBad, "state", "watch.json"), "utf8"))
    : null;
  check("broken head and outside link are flagged unreadable without crashing",
    out.status === 0 && /WAKE could not read letters\/0001-broken\.md/.test(out.stdout) &&
    wj && wj.unreadable >= (linked ? 2 : 1),
    out.stdout.trim());

  // 10. Unreadable folder -> exit 2 on --check
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    const stDir = path.join(deskLocked, "state");
    fs.mkdirSync(stDir, { recursive: true });
    fs.chmodSync(stDir, 0o000);
    try {
      out = runSync(["--check"], deskLocked);
      check("unreadable state/ folder returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());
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
  console.log("watch.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
