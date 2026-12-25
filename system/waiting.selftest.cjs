// Self-test of waiting.cjs: node waiting.selftest.cjs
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

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-waiting-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "secret.md"), "# Secret\n");

const realProg = path.join(__dirname, "waiting.cjs");
const prog = planted ? path.join(root, "planted-waiting.cjs") : realProg;
if (planted) fs.writeFileSync(prog, "process.exit(0);\n");

function run(args, cwd = desk) {
  return spawnSync(process.execPath, [prog, "--desk", cwd, ...args], { encoding: "utf8" });
}

function runAsync(args, cwd = desk) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [prog, "--desk", cwd, ...args], { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
  });
}

async function main() {
  console.log("waiting.cjs self-test");

  // 1. --help has five lines
  let out = run(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // 2. Nothing there on empty desk
  out = run(["list"]);
  check("empty desk prints nothing there and exits 0", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. Hand-written text, CRLF, Example heading, accents, pipe and quote
  const seed = [
    "# Waiting for you",
    "",
    "Hand-written note by the owner: keep this line verbatim.",
    "",
    "## Example: opening hours on the invented bakery page",
    "",
    "- Question: which hours go on the page?",
    "- Options: door or flyer",
    "- I would pick: door",
    "- What waits: bakery page",
    "",
    "## Owner scratch notes",
    "",
    "Call the café supplier about \"rye | wheat\" flour.",
    "",
  ].join("\r\n");
  fs.writeFileSync(path.join(desk, "DECISIONS.md"), seed);

  out = run(["list"]);
  check("Example and hand-written notes do not count as waiting items", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 4. Add items with accents, pipe, quotes, and due dates around midnight
  out = run([
    "--now", "2030-03-04T23:59:30-08:00",
    "add",
    "--title", "Café menu \"A | B\"",
    "--question", "Keep \"rye | oat\" on the café board?",
    "--options", "rye | oat, or rye only",
    "--pick", "rye | oat",
    "--waits", "menu print",
    "--minutes", "15",
    "--day", "2030-03-04",
  ]);
  check("add item with accent, pipe, quote succeeds", out.status === 0 && /all well/i.test(out.stdout), out.stdout.trim());

  out = run([
    "--now", "2030-03-04T23:59:30-08:00",
    "add",
    "--title", "Sign paint",
    "--question", "Blue or green sign?",
    "--options", "blue, green",
    "--pick", "blue",
    "--waits", "sign order",
    "--minutes", "45",
    "--day", "2030-03-10",
  ]);
  check("add second heavier future item succeeds", out.status === 0);

  // 5. Clock around midnight: at 23:59:30-08:00 on 2030-03-04, 2030-03-04 is DUE (0 late)
  out = run(["--now", "2030-03-04T23:59:30-08:00", "list"]);
  check("before midnight 2030-03-04 is DUE, not late, sum is 60m",
    out.status === 0 && /60 minutes total \(0 late\)/.test(out.stdout) && /\[DUE\] Café menu "A \| B"/.test(out.stdout),
    out.stdout.trim());

  // At 00:00:30-08:00 on 2030-03-05, 2030-03-04 is LATE and comes first
  out = run(["--now", "2030-03-05T00:00:30-08:00", "list"]);
  const listLines = out.stdout.trim().split("\n");
  check("after midnight 2030-03-04 is LATE and listed before heavier future item",
    out.status === 0 &&
    /60 minutes total \(1 late\)/.test(listLines[0]) &&
    listLines[1].includes("[LATE] Café menu") &&
    listLines[2].includes("[OPEN] Sign paint"),
    out.stdout.trim());

  // 6. Two adds at the same moment both survive
  const [r1, r2] = await Promise.all([
    runAsync(["--now", "2030-03-05T00:01:00-08:00", "add", "--title", "Race one", "--question", "Q1?", "--options", "a, b", "--pick", "a", "--waits", "w1", "--minutes", "10", "--day", "2030-03-08"]),
    runAsync(["--now", "2030-03-05T00:01:00-08:00", "add", "--title", "Race two", "--question", "Q2?", "--options", "c, d", "--pick", "c", "--waits", "w2", "--minutes", "20", "--day", "2030-03-08"]),
  ]);
  out = run(["--now", "2030-03-05T00:01:00-08:00", "list"]);
  check("two concurrent adds both survive",
    r1.status === 0 && r2.status === 0 && out.stdout.includes("Race one") && out.stdout.includes("Race two") && /90 minutes total/.test(out.stdout),
    out.stdout.trim());

  // 7. Answered moves item word for word to archive/, reminds about RULINGS.md, does not touch RULINGS.md or hand-written text
  fs.appendFileSync(path.join(desk, "DECISIONS.md"), "\nHand-written footer below the last item.\n");
  out = run(["--now", "2030-03-05T00:02:00-08:00", "answered", "Café menu \"A | B\""]);
  const decisionsAfter = fs.readFileSync(path.join(desk, "DECISIONS.md"), "utf8");
  const archDir = path.join(desk, "archive");
  const archFiles = fs.existsSync(archDir) ? fs.readdirSync(archDir) : [];
  const archText = archFiles.length ? fs.readFileSync(path.join(archDir, archFiles[0]), "utf8") : "";
  check("answered archives word for word and reminds about RULINGS.md",
    out.status === 0 &&
    /RULINGS\.md/.test(out.stdout) &&
    !fs.existsSync(path.join(desk, "RULINGS.md")) &&
    archText.includes('## Café menu "A | B"') &&
    archText.includes('- Question: Keep "rye | oat" on the café board?'),
    out.stdout.trim());
  check("hand-written text and Example stay intact after add and answered",
    decisionsAfter.includes("Hand-written note by the owner: keep this line verbatim.") &&
    decisionsAfter.includes("Hand-written footer below the last item.") &&
    decisionsAfter.includes("## Owner scratch notes") &&
    decisionsAfter.includes('Call the café supplier about "rye | wheat" flour.') &&
    decisionsAfter.includes("## Example: opening hours on the invented bakery page") &&
    !decisionsAfter.includes('## Café menu "A | B"') &&
    !decisionsAfter.includes("\r\n"));

  // 8. Broken head in DECISIONS.md -> exit 2
  const deskBrokenHead = path.join(root, "desk-head");
  fs.mkdirSync(deskBrokenHead);
  fs.writeFileSync(path.join(deskBrokenHead, "DECISIONS.md"), "---\nowner: test\nno closing fence\n");
  out = run(["list"], deskBrokenHead);
  check("broken head returns exit 2 and could not read", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // 9. Half-written item -> exit 2
  const deskHalf = path.join(root, "desk-half");
  fs.mkdirSync(deskHalf);
  fs.writeFileSync(path.join(deskHalf, "DECISIONS.md"), "## Cut short\n\n- Question: should we\n- Minutes: ten\n");
  out = run(["list"], deskHalf);
  check("half-written / invalid item returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // One item that is not in order does not hide the others
  const good = "## Paint\n\n- Question: blue or green?\n- Minutes: 5\n- Day: none\n\n## Bread\n\n- Question: rye?\n- Minutes: 10\n- Day:\n";
  fs.writeFileSync(path.join(deskHalf, "DECISIONS.md"), good);
  out = run(["list"], deskHalf);
  check("no day, written as none or left empty, is in order", out.status === 0 && /All well: 2 waiting, 15 minutes/.test(out.stdout), out.stdout.trim());
  fs.writeFileSync(path.join(deskHalf, "DECISIONS.md"), good + "\n## Oven\n\n- Question: which oven?\n- Day: soon\n");
  out = run(["list"], deskHalf);
  check("one bad item is named and shown, the others are listed, exit 2", out.status === 2 && !/all well/i.test(out.stdout) &&
    /invalid Day "soon" in "Oven"/.test(out.stdout) && /\[CHECK\] Oven/.test(out.stdout) && /\[OPEN\] Paint/.test(out.stdout) && /\[OPEN\] Bread/.test(out.stdout), out.stdout.trim());

  // 10. Symlink leading outside desk is not followed -> exit 2
  const deskLink = path.join(root, "desk-link");
  fs.mkdirSync(deskLink);
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "secret.md"), path.join(deskLink, "DECISIONS.md")); } catch { linked = false; }
  if (linked) {
    out = run(["list"], deskLink);
    check("symlink outside desk is refused with exit 2", out.status === 2 && /outside|could not read/i.test(out.stdout), out.stdout.trim());
  } else {
    console.log("  skip  platform did not allow symlink");
  }

  // 11. Unreadable folder -> exit 2
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    fs.mkdirSync(deskLocked);
    fs.writeFileSync(path.join(deskLocked, "DECISIONS.md"), "# Waiting\n");
    fs.chmodSync(deskLocked, 0o000);
    try {
      out = run(["list"], deskLocked);
      check("unreadable folder returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());
    } finally {
      fs.chmodSync(deskLocked, 0o755);
    }
  } else {
    console.log("  skip  chmod 000 check skipped on win32 or root");
  }
}

main().finally(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log("waiting.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
