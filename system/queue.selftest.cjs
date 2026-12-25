// Self-test of queue.cjs: node queue.selftest.cjs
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

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-queue-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "0001-outside.md"), "---\nid: 0001\ntitle: Outside\nstate: waiting\n---\n\nText\n");

const realProg = path.join(__dirname, "queue.cjs");
const prog = planted ? path.join(root, "planted-queue.cjs") : realProg;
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

function writeOrder(dir, filename, head, crlf = false) {
  const eol = crlf ? "\r\n" : "\n";
  const lines = ["---"];
  for (const [k, v] of Object.entries(head)) lines.push(`${k}: ${v}`);
  lines.push("---", "", "Helper order text.", "", "## Answer", "", "## Looked at", "");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, filename), lines.join(eol));
}

async function main() {
  console.log("queue.cjs self-test");

  // 1. --help five lines
  let out = run(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // 2. Empty desk -> nothing there
  out = run(["list"]);
  check("empty desk says nothing there", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. Ordering: ready before blocked, then day, then number; CRLF, accents, pipe, quote
  writeOrder(path.join(desk, "done"), "0001-base.md", {
    id: "0001", title: "Base task", for: "helper", state: "done",
    looked: "2030-03-04T23:55:00-08:00", proof: "opened output file",
  }, true);
  writeOrder(path.join(desk, "orders"), "0002-blocked.md", {
    id: "0002", title: "Waits for 0004", for: "helper", state: "waiting", after: "0004", day: "2030-03-01",
  });
  writeOrder(path.join(desk, "orders"), "0004-later.md", {
    id: "0004", title: "Later ready", for: "reader", state: "waiting", after: "0001", day: "2030-03-05",
  });
  writeOrder(path.join(desk, "orders"), "0003-early.md", {
    id: "0003", title: 'Café "A | B" early', for: "helper", state: "waiting", after: "0001", day: "2030-03-04",
  }, true);
  writeOrder(path.join(desk, "orders"), "0005-tie.md", {
    id: "0005", title: "Tie day higher id", for: "helper", state: "waiting", after: "", day: "2030-03-04",
  });

  out = run(["list"]);
  const lines = out.stdout.trim().split("\n");
  check("orders sorted: ready (0003, 0005, 0004) then blocked (0002), accents/pipe/quote preserved",
    out.status === 0 &&
    /all well: 4 waiting \(3 ready, 1 blocked\)/i.test(lines[0]) &&
    lines[1].includes("[READY] 0003") && lines[1].includes('Café "A | B" early') &&
    lines[2].includes("[READY] 0005") &&
    lines[3].includes("[READY] 0004") &&
    lines[4].includes("[BLOCKED] 0002"),
    out.stdout.trim());

  // 4. next asks gate.cjs (yes when limits allow, no when tight, unknown when broken) and starts nothing
  fs.mkdirSync(path.join(desk, "state"), { recursive: true });
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: 101, maxMemory: 101, maxWeek: 85, sampleMs: 80 }));
  out = run(["next", "--sample-ms", "80", "--now", "2030-03-04T23:59:30-08:00"]);
  check("next names 0003 when gate says yes and leaves state waiting",
    out.status === 0 && /all well: next is 0003/i.test(out.stdout) &&
    fs.readFileSync(path.join(desk, "orders", "0003-early.md"), "utf8").includes("state: waiting"),
    out.stdout.trim());

  // Tight gate -> next returns 1
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), JSON.stringify({ maxCpu: -1, maxMemory: 101, maxWeek: 85, sampleMs: 80 }));
  out = run(["next", "--sample-ms", "80", "--now", "2030-03-05T00:00:30-08:00"]);
  check("next refuses with exit 1 when gate says no", out.status === 1 && /gate no/i.test(out.stdout), out.stdout.trim());

  // Corrupt gate-limits -> next returns 2
  fs.writeFileSync(path.join(desk, "state", "gate-limits.json"), "{broken");
  out = run(["next", "--sample-ms", "80"]);
  check("next returns exit 2 when gate says unknown", out.status === 2 && /unknown/i.test(out.stdout), out.stdout.trim());

  // 5. Two queue list runs at the same moment
  const [q1, q2] = await Promise.all([runAsync(["list"]), runAsync(["list"])]);
  check("two concurrent list runs both succeed cleanly", q1.status === 0 && q2.status === 0 && q1.stdout === q2.stdout);

  // 6. Missing dependency and cycle are named (exit 1)
  const deskProb = path.join(root, "desk-prob");
  writeOrder(path.join(deskProb, "orders"), "0010-missing.md", {
    id: "0010", title: "Needs ghost", for: "helper", state: "waiting", after: "0099", day: "2030-03-04",
  });
  writeOrder(path.join(deskProb, "orders"), "0011-a.md", {
    id: "0011", title: "Loop A", for: "helper", state: "waiting", after: "0012", day: "2030-03-04",
  });
  writeOrder(path.join(deskProb, "orders"), "0012-b.md", {
    id: "0012", title: "Loop B", for: "helper", state: "waiting", after: "0011", day: "2030-03-04",
  });
  out = run(["list"], deskProb);
  check("missing dependency and cycle are both named with exit 1",
    out.status === 1 &&
    /waits for 0099, which does not exist/.test(out.stdout) &&
    /cycle: 0011 -> 0012 -> 0011/.test(out.stdout),
    out.stdout.trim());

  // 7. Broken head / half-written order -> exit 2
  const deskBroken = path.join(root, "desk-broken");
  fs.mkdirSync(path.join(deskBroken, "orders"), { recursive: true });
  fs.writeFileSync(path.join(deskBroken, "orders", "0001-half.md"), "---\nid: 0001\nstate: waiting\n");
  out = run(["list"], deskBroken);
  check("half-written / broken head returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // 8. Symlink outside desk is refused -> exit 2
  const deskLink = path.join(root, "desk-link");
  fs.mkdirSync(path.join(deskLink, "orders"), { recursive: true });
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "0001-outside.md"), path.join(deskLink, "orders", "0001-escape.md")); } catch { linked = false; }
  if (linked) {
    out = run(["list"], deskLink);
    check("symlink outside desk returns exit 2", out.status === 2 && /outside|could not read/i.test(out.stdout), out.stdout.trim());
  } else {
    console.log("  skip  platform did not allow symlink");
  }

  // 9. Unreadable orders/ folder -> exit 2
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    const odir = path.join(deskLocked, "orders");
    fs.mkdirSync(odir, { recursive: true });
    fs.chmodSync(odir, 0o000);
    try {
      out = run(["list"], deskLocked);
      check("unreadable orders/ folder returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());
    } finally {
      fs.chmodSync(odir, 0o755);
    }
  } else {
    console.log("  skip  chmod 000 check skipped on win32 or root");
  }
}

main().finally(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log("queue.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
