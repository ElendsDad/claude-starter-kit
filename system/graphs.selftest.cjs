#!/usr/bin/env node
"use strict";

// Self-test for graphs.cjs: node graphs.selftest.cjs
// With --plant it plants real faults and must FAIL (exit 1).

const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
const realScript = path.join(__dirname, "graphs.cjs");
const makeFoldersScript = path.join(__dirname, "make-folders.cjs");
const exampleDir = path.join(__dirname, "example");
const GRAPH_FILES = [
  "who-does-what.md",
  "job-path.md",
  "folders.md",
  "waiting.md",
  "week.md",
  "context.md",
];

let failed = 0;
process.exitCode = 1; // red until the last line says otherwise

function check(label, ok, detail) {
  if (!ok) failed++;
  const extra = !ok && detail ? " (" + detail + ")" : "";
  console.log((ok ? "  ok    " : "  FAIL  ") + label + extra);
}

function runNode(scriptPath, args, cwd) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: "utf8",
    env: process.env,
  });
}

function copyTree(src, dst) {
  fs.mkdirSync(dst, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dst, entry.name);
    if (entry.isDirectory()) copyTree(s, d);
    else if (entry.isFile()) fs.copyFileSync(s, d);
  }
}

function writeOrder(dir, id, fields) {
  const head = [
    "---",
    "id: " + id,
    "title: " + (fields.title || "Order " + id),
    "for: " + (fields.forWhom || "helper"),
    "by: orchestrator",
    "state: " + (fields.state || "waiting"),
    "after: " + (fields.after || ""),
    "created: " + (fields.created || "2030-03-04T09:10:00+00:00"),
    "out: " + (fields.out || ""),
    "back: " + (fields.back || ""),
    "looked: " + (fields.looked || ""),
    "package: " + (fields.pkg || "spring-window"),
    "day: " + (fields.day || "2030-03-06"),
    "word: " + (fields.word || ""),
    "proof: " + (fields.proof || ""),
    "---",
    "",
    "Order text.",
    "",
    "## Answer",
    "",
    "## Looked at",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, id + "-item.md"), head, "utf8");
}

console.log("graphs self-test");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-graphs-")));
const chmodRestore = [];

try {
  let targetScript = realScript;
  if (planted) {
    // Planted faults: disables HTML escaping and coerces null context metrics to 0.
    const src = fs.readFileSync(realScript, "utf8");
    const broken = src
      .replace('function escHtml(raw) {', 'function escHtml(raw) { return String(raw == null ? "" : raw);')
      .replace('v === null || v === undefined ? { ok: true, value: null }', 'v === null || v === undefined ? { ok: true, value: 0 }');
    targetScript = path.join(root, "graphs-planted.cjs");
    fs.writeFileSync(targetScript, broken, "utf8");
    console.log("  note  planted faults: HTML escaping disabled and null context values turned into 0");
  }

  // 1. --help prints 5 lines and exits 0.
  let res = runNode(targetScript, ["--help"], root);
  const helpLines = (res.stdout || "").trimEnd().split("\n");
  check("--help exits 0 with five lines", res.status === 0 && helpLines.length === 5, "got " + helpLines.length);

  // 2. Bad option exits 1; missing desk exits 2.
  res = runNode(targetScript, ["--bogus"], root);
  check("unknown flag exits 1", res.status === 1, "status=" + res.status);
  res = runNode(targetScript, ["--desk", path.join(root, "does-not-exist")], root);
  check("missing desk exits 2", res.status === 2, "status=" + res.status);

  // 3. Empty desk (created by make-folders.cjs) -> exits 0, says nothing there, distinguishes empty from unreadable.
  const emptyDesk = path.join(root, "empty desk");
  fs.mkdirSync(emptyDesk);
  if (fs.existsSync(makeFoldersScript)) {
    runNode(makeFoldersScript, ["--desk", emptyDesk], root);
  }
  res = runNode(targetScript, ["--desk", emptyDesk], root);
  check("empty desk exits 0", res.status === 0, res.stderr);
  check("empty desk prints nothing there", res.stdout.startsWith("nothing there:"), res.stdout.trim());
  const emptyBoard = fs.readFileSync(path.join(emptyDesk, "reports", "board.html"), "utf8");
  check("empty board shows Nothing there and no UNREADABLE banner",
    emptyBoard.includes("Nothing there") && !emptyBoard.includes('<div class="alert-unr"'));

  // 4. Example desk -> builds all six Mermaid files and offline board.html cleanly.
  const exDesk = path.join(root, "example copy");
  copyTree(exampleDir, exDesk);
  fs.rmSync(path.join(exDesk, "reports", "graphs"), { recursive: true, force: true });
  fs.rmSync(path.join(exDesk, "reports", "board.html"), { force: true });
  res = runNode(targetScript, ["--desk", exDesk, "--now", "2030-03-06T16:30:00+00:00"], root);
  check("example desk exits 0", res.status === 0, res.stderr + " " + res.stdout);
  check("example desk prints all well", res.stdout.startsWith("all well:"), res.stdout.trim());

  let allMermaidOk = true;
  for (const name of GRAPH_FILES) {
    const p = path.join(exDesk, "reports", "graphs", name);
    if (!fs.existsSync(p)) {
      allMermaidOk = false;
      continue;
    }
    const txt = fs.readFileSync(p, "utf8");
    if (!txt.startsWith("Built ") || !txt.includes("```mermaid\n") || !txt.includes("\n```\n")) {
      allMermaidOk = false;
    }
  }
  check("all six Mermaid files created with header and fenced mermaid block", allMermaidOk);

  const exBoard = fs.readFileSync(path.join(exDesk, "reports", "board.html"), "utf8");
  check("board.html has zero external URLs and zero script tags",
    !exBoard.includes("http://") && !exBoard.includes("https://") && !/<script/i.test(exBoard));
  check("on a phone each picture keeps its size and slides sideways in its card",
    (exBoard.match(/<div class="pic"[^>]*><svg /g) || []).length === 6 && /max-width: 760px\) \{ \.pic svg\.chart \{ width: 780px/.test(exBoard));
  check("board.html contains all 6 SVGs and 6 tables",
    (exBoard.match(/<svg /g) || []).length === 6 && (exBoard.match(/<table>/g) || []).length === 6);
  check("board.html supports light and dark prefers-color-scheme", exBoard.includes("prefers-color-scheme: dark"));

  // Verify null gap in example context.jsonl is rendered as gap/unknown, never 0%.
  const exCtxMd = fs.readFileSync(path.join(exDesk, "reports", "graphs", "context.md"), "utf8");
  check("context.md represents null as gap/unknown, never 0%", exCtxMd.includes("GAP: conv unknown (null)"));
  const convPathMatch = /<path d="([^"]+)" fill="none" class="series-conv"\/>/.exec(exBoard);
  const mCount = convPathMatch ? (convPathMatch[1].match(/\bM\b/g) || []).length : 0;
  check("board.html SVG breaks conversation line across null gap (multiple M segments)", mCount >= 2, "M count=" + mCount);
  check("board.html table shows unknown (gap) for null", exBoard.includes("unknown (gap)"));

  // 5. --order 0001 and missing --order 9999.
  res = runNode(targetScript, ["--desk", exDesk, "--order", "0001", "--now", "2030-03-06T16:30:00+00:00"], root);
  check("--order 0001 exits 0", res.status === 0, res.stderr);
  const jobOne = fs.readFileSync(path.join(exDesk, "reports", "graphs", "job-path.md"), "utf8");
  check("--order 0001 shows all six stages from word to done",
    jobOne.includes("word [ok]") && jobOne.includes("order [ok]") && jobOne.includes("done [ok]"));

  res = runNode(targetScript, ["--desk", exDesk, "--order", "9999", "--now", "2030-03-06T16:30:00+00:00"], root);
  check("missing --order 9999 exits 1", res.status === 1, "status=" + res.status);

  // 6. Safety: plant every hazardous title shape (each short enough to appear in labels) plus a very long title.
  const safetyDesk = path.join(root, "safety desk");
  fs.mkdirSync(path.join(safetyDesk, "orders"), { recursive: true });
  fs.mkdirSync(path.join(safetyDesk, "state"), { recursive: true });
  writeOrder(path.join(safetyDesk, "orders"), "0001", {
    title: 'Quotes "a" <img src=x> & | [b](c){d}',
    forWhom: "helper",
    state: "out",
    day: "2030-03-06",
  });
  writeOrder(path.join(safetyDesk, "orders"), "0002", {
    title: "Break\rhere </script> end",
    forWhom: "helper",
    state: "waiting",
    day: "2030-03-06",
  });
  writeOrder(path.join(safetyDesk, "orders"), "0003", {
    title: "Long " + "L".repeat(300),
    forWhom: "reader",
    state: "out",
    day: "2030-03-06",
  });
  fs.writeFileSync(
    path.join(safetyDesk, "DECISIONS.md"),
    "# Waiting for you\n\n## Pick </script> & \"quotes\" | [x] end\n- Question: which <tag>?\n- What waits: order 0001\n- Since: 2030-03-05\n",
    "utf8"
  );
  res = runNode(targetScript, ["--desk", safetyDesk, "--now", "2030-03-06T12:00:00+00:00"], root);
  check("safety desk exits 0", res.status === 0, res.stderr);

  const safeBoard = fs.readFileSync(path.join(safetyDesk, "reports", "board.html"), "utf8");
  check("board.html escapes </script>, <script>, and <img",
    !safeBoard.includes("</script>") && !safeBoard.includes("<script>") && !safeBoard.includes("<img "));
  check("board.html preserves escaped text for quotes, <, >, &, |, brackets, end",
    safeBoard.includes("&lt;/script&gt;") && safeBoard.includes("&quot;a&quot;") && safeBoard.includes("&amp;"));

  const safeWhoMd = fs.readFileSync(path.join(safetyDesk, "reports", "graphs", "who-does-what.md"), "utf8");
  const safeWaitMd = fs.readFileSync(path.join(safetyDesk, "reports", "graphs", "waiting.md"), "utf8");
  const mermaidBlock = safeWhoMd.split("```mermaid\n")[1].split("\n```")[0];
  const mChecks = {
    noCloseScript: !mermaidBlock.includes("</script>"),
    noImg: !mermaidBlock.includes("<img"),
    noPipe: !mermaidBlock.includes("|"),
    noCr: !mermaidBlock.includes("\r"),
    noBareEnd: !/\bend\b/.test(mermaidBlock.replace(/^\s*end\s*$/gm, "")),
    hasQuot: mermaidBlock.includes("&quot;a&quot;"),
    hasPipeEnt: mermaidBlock.includes("&#124;"),
    hasBracketEnt: mermaidBlock.includes("&#91;b&#93;"),
    hasCloseScriptEnt: mermaidBlock.includes("&lt;/script&gt;"),
    hasEndEnt: mermaidBlock.includes("&#101;nd"),
    waitHasEndEnt: safeWaitMd.includes("&#101;nd"),
  };
  const failedM = Object.entries(mChecks).filter(([, v]) => !v).map(([k]) => k);
  check("Mermaid escapes quotes, <, >, &, |, brackets, line break, </script> and keyword end",
    failedM.length === 0, failedM.join(", "));
  check("Mermaid truncates very long title", !mermaidBlock.includes("L".repeat(80)));

  // 7. Truthfulness: unreadable files appear as UNREADABLE with count and exit 1.
  const badDesk = path.join(root, "unreadable desk");
  fs.mkdirSync(path.join(badDesk, "orders"), { recursive: true });
  fs.mkdirSync(path.join(badDesk, "state"), { recursive: true });
  fs.writeFileSync(path.join(badDesk, "orders", "0001-broken.md"), "no front matter here\n", "utf8");
  fs.writeFileSync(
    path.join(badDesk, "state", "context.jsonl"),
    '{"time":"2030-03-06T09:00:00+00:00","session":"s1","percent":25,"fiveHour":10,"week":5}\nnot json at all\n',
    "utf8"
  );
  if (process.platform !== "win32" && typeof process.getuid === "function" && process.getuid() !== 0) {
    const locked = path.join(badDesk, "orders", "0002-locked.md");
    fs.writeFileSync(locked, "---\nid: 0002\n---\n", "utf8");
    fs.chmodSync(locked, 0o000);
    chmodRestore.push(locked);
  }
  res = runNode(targetScript, ["--desk", badDesk, "--now", "2030-03-06T12:00:00+00:00"], root);
  check("unreadable desk exits 1 and prints unreadable", res.status === 1 && res.stdout.startsWith("unreadable:"), "status=" + res.status + " out=" + res.stdout.trim());
  const badBoard = fs.readFileSync(path.join(badDesk, "reports", "board.html"), "utf8");
  const badCtxMd = fs.readFileSync(path.join(badDesk, "reports", "graphs", "context.md"), "utf8");
  check("UNREADABLE appears with count in board.html and Mermaid",
    badBoard.includes("UNREADABLE") && badBoard.includes('<div class="alert-unr"') && badCtxMd.includes("UNREADABLE: 1"));

  // 8. Symlink escaping desk in reports -> exits 2 and writes nothing outside.
  const outsideDir = path.join(root, "outside");
  fs.mkdirSync(outsideDir);
  const escapeDesk = path.join(root, "escape desk");
  fs.mkdirSync(escapeDesk);
  let linkOk = false;
  try {
    fs.symlinkSync(outsideDir, path.join(escapeDesk, "reports"), "dir");
    linkOk = true;
  } catch (_err) {
    console.log("  note  symlink test skipped on this platform");
  }
  if (linkOk) {
    res = runNode(targetScript, ["--desk", escapeDesk], root);
    check("symlink reports/ outside desk exits 2 and writes nothing outside",
      res.status === 2 && fs.readdirSync(outsideDir).length === 0, "status=" + res.status);
  }

  // 9. Size and speed: 3,000 orders built in under 10 seconds with readable caps.
  const bigDesk = path.join(root, "big desk");
  fs.mkdirSync(path.join(bigDesk, "orders"), { recursive: true });
  fs.mkdirSync(path.join(bigDesk, "done"), { recursive: true });
  for (let i = 1; i <= 1500; i++) {
    const id = String(i).padStart(4, "0");
    writeOrder(path.join(bigDesk, "done"), id, {
      title: "Closed flower job " + id,
      state: "done",
      day: "2030-03-04",
      created: "2030-03-04T08:00:00+00:00",
      out: "2030-03-04T08:10:00+00:00",
      back: "2030-03-04T08:30:00+00:00",
      looked: "2030-03-04T08:45:00+00:00",
      proof: "checked list",
    });
  }
  for (let i = 1501; i <= 3000; i++) {
    const id = String(i).padStart(4, "0");
    writeOrder(path.join(bigDesk, "orders"), id, {
      title: "Open flower job " + id,
      forWhom: i % 5 === 0 ? "reader" : "helper",
      state: i % 3 === 0 ? "out" : "waiting",
      day: i % 10 === 0 ? "2030-03-05" : "2030-03-06",
      created: "2030-03-06T09:00:00+00:00",
    });
  }
  const t0 = Date.now();
  res = runNode(targetScript, ["--desk", bigDesk, "--now", "2030-03-06T12:00:00+00:00"], root);
  const elapsedMs = Date.now() - t0;
  check("3,000-order desk builds in under 10 seconds (took " + elapsedMs + " ms)",
    res.status === 0 && elapsedMs < 10000, "status=" + res.status + " ms=" + elapsedMs);
  const bigBoard = fs.readFileSync(path.join(bigDesk, "reports", "board.html"), "utf8");
  const bigJobMd = fs.readFileSync(path.join(bigDesk, "reports", "graphs", "job-path.md"), "utf8");
  check("3,000-order outputs cap rows and state how many are not shown",
    bigBoard.includes("not shown") && bigJobMd.includes("2990 not shown") && bigBoard.length < 250000,
    "board bytes=" + bigBoard.length);
} finally {
  for (const p of chmodRestore) {
    try {
      fs.chmodSync(p, 0o644);
    } catch (_err) {
      // ignore
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
}

if (planted) {
  console.log("This run had planted faults, so it must FAIL.");
}
console.log("graphs" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
process.exit(failed ? 1 : 0);
