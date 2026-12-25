// Self-test of tools-list.cjs: node tools-list.selftest.cjs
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

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-tools-")));
const desk = path.join(root, "desk");
const outside = path.join(root, "outside");
fs.mkdirSync(desk);
fs.mkdirSync(outside);
fs.writeFileSync(path.join(outside, "escape.cjs"), "// Outside tool\n");

const realProg = path.join(__dirname, "tools-list.cjs");
const prog = planted ? path.join(root, "planted-tools-list.cjs") : realProg;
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
  console.log("tools-list.cjs self-test");

  // 1. --help five lines
  let out = run(["--help"]);
  const helpLines = out.stdout.trim().split("\n");
  check("--help exits 0 with five lines", out.status === 0 && helpLines.length === 5, "lines=" + helpLines.length);

  // 2. Empty desk -> nothing there
  out = run([]);
  check("empty desk says nothing there", out.status === 0 && /nothing there/i.test(out.stdout), out.stdout.trim());

  // 3. Tools with help (CRLF, accent, pipe, quote), without help, and with self-test
  const toolsDir = path.join(desk, "tools");
  fs.mkdirSync(toolsDir, { recursive: true });
  fs.writeFileSync(path.join(toolsDir, "bakery.cjs"),
    '#!/usr/bin/env node\r\n// Checks café hours "A | B" on the board.\r\nconsole.log("hi");\r\n');
  const marker = path.join(desk, "selftest-ran.flag");
  fs.writeFileSync(path.join(toolsDir, "bakery.selftest.cjs"),
    `const fs = require("fs"); fs.writeFileSync(${JSON.stringify(marker)}, "ran"); process.exit(0);\n`);
  fs.writeFileSync(path.join(toolsDir, "bare.cjs"),
    "console.log(1 + 1);\n");

  // Without --test: builds TOOLS.md, does NOT run self-test, marks bare.cjs as (no help line)
  out = run(["--now", "2030-03-04T23:59:30-08:00"]);
  const md1 = fs.existsSync(path.join(toolsDir, "TOOLS.md")) ? fs.readFileSync(path.join(toolsDir, "TOOLS.md"), "utf8") : "";
  check("builds tools/TOOLS.md without running self-tests",
    out.status === 0 && /all well: wrote tools\/TOOLS\.md with 2 tool/i.test(out.stdout) &&
    !fs.existsSync(marker) &&
    md1.includes('Checks café hours "A \\| B" on the board.') &&
    md1.includes("| `bare.cjs` | (no help line) | no | none |") &&
    md1.includes("| `bakery.cjs` |") && md1.includes("| never |"),
    out.stdout.trim());

  // 4. With --test across midnight: runs self-test and records lastPassed
  out = run(["--test", "--now", "2030-03-05T00:00:30-08:00"]);
  const md2 = fs.existsSync(path.join(toolsDir, "TOOLS.md")) ? fs.readFileSync(path.join(toolsDir, "TOOLS.md"), "utf8") : "";
  check("--test runs self-test and records midnight timestamp",
    out.status === 0 && fs.existsSync(marker) &&
    md2.includes("2030-03-05T00:00:30-08:00"),
    out.stdout.trim());

  // 5. Two concurrent runs leave valid TOOLS.md
  const [t1, t2] = await Promise.all([
    runAsync(["--now", "2030-03-05T00:01:00-08:00"]),
    runAsync(["--now", "2030-03-05T00:01:00-08:00"]),
  ]);
  const md3 = fs.existsSync(path.join(toolsDir, "TOOLS.md")) ? fs.readFileSync(path.join(toolsDir, "TOOLS.md"), "utf8") : "";
  check("two concurrent runs succeed and leave intact tools/TOOLS.md",
    t1.status === 0 && t2.status === 0 && md3.includes("bakery.cjs") && md3.includes("bare.cjs"));

  // What somebody wrote into TOOLS.md stays, wherever it stands
  const list = path.join(toolsDir, "TOOLS.md");
  const byHand = "# Our tools\r\n\r\n- `bakery.cjs`: DO NOT RUN without a yes: it reads the till.\r\n| `bare.cjs` | adds up | ours |\r\nno line end";
  fs.writeFileSync(list, byHand);
  out = run([]);
  const first = fs.readFileSync(list, "utf8");
  run([]);
  const second = fs.readFileSync(list, "utf8");
  check("a list written by hand stays word for word, with one table below it",
    out.status === 0 && first.startsWith(byHand) && second.startsWith(byHand) && second.includes("| `bare.cjs` | (no help line) |") &&
    second.split("| Program | Help |").length === 2);
  fs.writeFileSync(list, second.replace("(no help line)", "DO NOT RUN on a Sunday").replace(/(\| `bakery\.cjs`)/, "- a line of ours in the middle\n$1") + "- a line of ours below\n");
  out = run([]);
  const third = fs.readFileSync(list, "utf8");
  check("a line written or changed inside the table is moved below it, and said",
    out.status === 0 && /2 line\(s\) written by hand/.test(out.stdout) && third.startsWith(byHand) && third.endsWith("- a line of ours below\n") &&
    third.includes("DO NOT RUN on a Sunday") && third.includes("- a line of ours in the middle") && third.includes("| `bare.cjs` | (no help line) |"));
  run([]);
  check("and stays there the next time", fs.readFileSync(list, "utf8").replace(/^Updated .*$/m, "").replace(/begin \w+/, "") === third.replace(/^Updated .*$/m, "").replace(/begin \w+/, ""));
  const odd = Buffer.from([0x23, 0x20, 0xe9, 0x0a]);
  fs.writeFileSync(list, odd);
  out = run([]);
  check("a list that is no UTF-8 text is left alone, with exit 2", out.status === 2 && fs.readFileSync(list).equals(odd));
  fs.rmSync(list);

  // 6. Failing self-test with --test returns exit 1
  fs.writeFileSync(path.join(toolsDir, "broken-tool.cjs"), "// A tool whose self-test fails.\n");
  fs.writeFileSync(path.join(toolsDir, "broken-tool.selftest.cjs"), "process.exit(1);\n");
  out = run(["--test", "--now", "2030-03-05T00:02:00-08:00"]);
  check("failing self-test returns exit 1", out.status === 1 && /test failed/i.test(out.stdout), out.stdout.trim());

  // 7. Half-written / broken state/tools-list.json -> exit 2
  const deskHalf = path.join(root, "desk-half");
  fs.mkdirSync(path.join(deskHalf, "tools"), { recursive: true });
  fs.mkdirSync(path.join(deskHalf, "state"), { recursive: true });
  fs.writeFileSync(path.join(deskHalf, "tools", "a.cjs"), "// Tool A\n");
  fs.writeFileSync(path.join(deskHalf, "state", "tools-list.json"), "---\nbroken head half json");
  out = run([], deskHalf);
  check("broken / half-written state/tools-list.json returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());

  // 8. Symlink outside desk is refused -> exit 2
  const deskLink = path.join(root, "desk-link");
  fs.mkdirSync(path.join(deskLink, "tools"), { recursive: true });
  let linked = true;
  try { fs.symlinkSync(path.join(outside, "escape.cjs"), path.join(deskLink, "tools", "escape.cjs")); } catch { linked = false; }
  if (linked) {
    out = run([], deskLink);
    check("symlink outside desk returns exit 2", out.status === 2 && /outside|could not read/i.test(out.stdout), out.stdout.trim());
  } else {
    console.log("  skip  platform did not allow symlink");
  }

  // 9. Unreadable tools/ folder -> exit 2
  if (process.platform !== "win32" && (!process.getuid || process.getuid() !== 0)) {
    const deskLocked = path.join(root, "desk-locked");
    const td = path.join(deskLocked, "tools");
    fs.mkdirSync(td, { recursive: true });
    fs.chmodSync(td, 0o000);
    try {
      out = run([], deskLocked);
      check("unreadable tools/ folder returns exit 2", out.status === 2 && /could not read/i.test(out.stdout), out.stdout.trim());
    } finally {
      fs.chmodSync(td, 0o755);
    }
  } else {
    console.log("  skip  chmod 000 check skipped on win32 or root");
  }
}

main().finally(() => {
  fs.rmSync(root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log("tools-list.cjs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
});
