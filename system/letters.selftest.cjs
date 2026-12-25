// Self-test of letters.cjs: node letters.selftest.cjs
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

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-letters-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "outside.txt"), "do not read\n");

const realProg = path.join(__dirname, "letters.cjs");
const prog = planted ? path.join(root, "planted-letters.cjs") : realProg;
if (planted) fs.writeFileSync(prog, "process.exit(0);\n");

function run(args, input, cwd = desk) {
  return spawnSync(process.execPath, [prog, "--desk", cwd, ...args], {
    input: input === undefined ? undefined : input,
    encoding: "utf8",
  });
}

function runAsync(args, input, cwd = desk) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [prog, "--desk", cwd, ...args], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("close", (status) => resolve({ status, stdout, stderr }));
    child.stdin.end(input || "");
  });
}

async function main() {
  console.log("letters.cjs self-test");

  // 1. --help five lines
  let out = run(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // 2. Empty desk -> nothing there
  out = run(["list"]);
  check("empty desk says nothing there", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. Rejects command-line text
  out = run(["new", "--from", "orch", "--to", "helper", "--about", "test", "--body", "forbidden"]);
  check("refuses --body on command line", out.status === 1 && /never from the command line/i.test(out.stdout), out.stdout.trim());

  out = run(["new", "--from", "orch", "--to", "helper", "--about", "test", "inline text"]);
  check("refuses positional text on command line", out.status === 1 && /never from the command line/i.test(out.stdout), out.stdout.trim());

  // 4. Two sessions write at the same moment -> two numbers (0001 and 0002), with accents, pipe, quote, CRLF, midnight clock
  const [a, b] = await Promise.all([
    runAsync(["--now", "2030-03-04T23:59:50-08:00", "new", "--from", "café", "--to", "baker", "--about", 'hours "A | B"', "--needs", "answer"], "Line one\r\nLine \"two | café\"\r\n"),
    runAsync(["--now", "2030-03-05T00:00:10-08:00", "new", "--from", "baker", "--to", "café", "--about", "flour order", "--needs", "nothing"], "Need rye flour.\r\n"),
  ]);
  const files = fs.existsSync(path.join(desk, "letters")) ? fs.readdirSync(path.join(desk, "letters")).sort() : [];
  check("two concurrent writes get two distinct numbers 0001 and 0002",
    a.status === 0 && b.status === 0 && files.length === 2 &&
    files[0].startsWith("0001-") && files[1].startsWith("0002-"),
    files.join(", "));

  // Check CRLF written as LF and accents/pipes/quotes/midnight preserved
  const letter1 = files[0] ? fs.readFileSync(path.join(desk, "letters", files[0]), "utf8") : "";
  const letter2 = files[1] ? fs.readFileSync(path.join(desk, "letters", files[1]), "utf8") : "";
  const combined = letter1 + "\n" + letter2;
  check("written as LF with accents, pipe, quote, and local midnight times",
    !letter1.includes("\r\n") && !letter2.includes("\r\n") &&
    combined.includes('about: hours "A | B"') &&
    combined.includes("2030-03-04T23:59:50-08:00") &&
    combined.includes("2030-03-05T00:00:10-08:00"));

  // Find which ID is the one needing answer
  const needsFile = letter1.includes("needs: answer") ? files[0] : files[1];
  const needsId = needsFile.slice(0, 4);

  // 5. waiting shows the unanswered letter
  out = run(["waiting"]);
  check("waiting shows unanswered letter", out.status === 0 && /all well: 1 letter/i.test(out.stdout) && out.stdout.includes(needsId), out.stdout.trim());

  // 6. Preserve unknown head field when reading
  const fpNeeds = path.join(desk, "letters", needsFile);
  const rawNeeds = fs.readFileSync(fpNeeds, "utf8").replace("---\n\n", "extra: keep-me\n---\n\n");
  fs.writeFileSync(fpNeeds, rawNeeds);
  out = run(["--now", "2030-03-05T00:05:00-08:00", "read", String(Number(needsId))]);
  const afterRead = fs.readFileSync(fpNeeds, "utf8");
  check("read marks read timestamp and keeps unknown head fields",
    out.status === 0 && /all well/i.test(out.stdout) &&
    afterRead.includes("read: 2030-03-05T00:05:00-08:00") &&
    afterRead.includes("extra: keep-me"),
    out.stdout.trim());

  // 7. New from --file answering needsId removes it from waiting
  fs.writeFileSync(path.join(desk, "draft.txt"), "Use the door hours.\r\n");
  out = run(["--now", "2030-03-05T00:06:00-08:00", "new", "--from", "baker", "--to", "café", "--about", "reply", "--needs", "nothing", "--answers", needsId, "--file", "draft.txt"]);
  check("new from --file creates 0003 answering the waiting letter", out.status === 0 && out.stdout.includes("(0003)"), out.stdout.trim());

  out = run(["waiting"]);
  check("waiting is now nothing there after answer", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 8. Symlink --file outside desk is refused
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "outside.txt"), path.join(desk, "escape.txt")); } catch { linked = false; }
  if (linked) {
    out = run(["new", "--from", "a", "--to", "b", "--about", "x", "--file", "escape.txt"]);
    check("symlink --file outside desk is refused with exit 2", out.status === 2 && /outside|could not read/i.test(out.stdout), out.stdout.trim());
  } else {
    console.log("  skip  platform did not allow symlink");
  }

  // 9. Broken head and half-written file -> exit 2
  const deskBroken = path.join(root, "desk-broken");
  fs.mkdirSync(path.join(deskBroken, "letters"), { recursive: true });
  fs.writeFileSync(path.join(deskBroken, "letters", "0001-a-b-half.md"), "---\nid: 0001\nfrom: a\n");
  out = run(["list"], undefined, deskBroken);
  check("broken / half-written head returns exit 2 and could not read", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // 10. Unreadable letters/ folder -> exit 2
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    const ldir = path.join(deskLocked, "letters");
    fs.mkdirSync(ldir, { recursive: true });
    fs.chmodSync(ldir, 0o000);
    try {
      out = run(["list"], undefined, deskLocked);
      check("unreadable letters/ folder returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());
    } finally {
      fs.chmodSync(ldir, 0o755);
    }
  } else {
    console.log("  skip  chmod 000 check skipped on win32 or root");
  }
}

main().finally(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log("letters.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
