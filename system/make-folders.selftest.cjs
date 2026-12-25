#!/usr/bin/env node
"use strict";

// Self-test for make-folders.cjs: node make-folders.selftest.cjs
// With --plant it plants a real fault and must FAIL (exit 1).

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
const realScript = path.join(__dirname, "make-folders.cjs");
const foldersDir = path.join(__dirname, "folders");
const FOLDERS = [
  "orders",
  "done",
  "letters",
  "rulings",
  "waiting-for-you",
  "memory",
  "state",
  "handover",
  "managers",
  "reports",
  "tools",
  "archive",
];

let failed = 0;
process.exitCode = 1; // red until the last line says otherwise

function check(label, ok, detail) {
  if (!ok) failed++;
  const extra = !ok && detail ? " (" + detail + ")" : "";
  console.log((ok ? "  ok    " : "  FAIL  ") + label + extra);
}

function sha256(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function hashTree(rootDir) {
  const out = {};
  function walk(dir, rel) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const r = rel ? rel + "/" + entry.name : entry.name;
      if (entry.isDirectory()) walk(full, r);
      else if (entry.isFile()) out[r] = sha256(full);
    }
  }
  walk(rootDir, "");
  return out;
}

function runScript(scriptPath, args, cwd) {
  return spawnSync(process.execPath, [scriptPath, ...args], {
    cwd,
    encoding: "utf8",
    env: process.env,
  });
}

console.log("make-folders self-test");
const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit-folders-")));
const chmodRestore = [];

try {
  let targetScript = realScript;
  if (planted) {
    // Planted fault: replaces writeNewFileAtomic with unconditional write and disables file-vs-folder check.
    const src = fs.readFileSync(realScript, "utf8");
    const broken = src
      .replace('if (f.exists) {', 'if (false && f.exists) {')
      .replace('fs.linkSync(tmpPath, destPath);', 'fs.renameSync(tmpPath, destPath);');
    targetScript = path.join(root, "make-folders-planted.cjs");
    fs.writeFileSync(targetScript, broken, "utf8");
    console.log("  note  planted fault: overwrite guard disabled so existing files are overwritten");
  }

  // 1. --help prints 5 lines and exits 0.
  let res = runScript(targetScript, ["--help"], root);
  const helpLines = (res.stdout || "").trimEnd().split("\n");
  check("--help exits 0 with five lines", res.status === 0 && helpLines.length === 5, "got " + helpLines.length + " lines");

  // 2. Unknown flag exits 1.
  res = runScript(targetScript, ["--not-a-flag"], root);
  check("unknown flag exits 1", res.status === 1, "status=" + res.status);

  // 3. Dry-run on empty folder writes nothing.
  const dryDesk = path.join(root, "dry desk");
  fs.mkdirSync(dryDesk);
  res = runScript(targetScript, ["--desk", dryDesk, "--dry-run"], root);
  check("--dry-run exits 0", res.status === 0, res.stderr);
  check("--dry-run creates nothing", fs.readdirSync(dryDesk).length === 0);
  check("--dry-run reports what it would create", res.stdout.includes("would create dir: orders/"));

  // 4. First run on empty folder creates all 12 folders, READMEs, empty INDEX.md and LOG.md.
  const desk = path.join(root, "empty desk");
  fs.mkdirSync(desk);
  res = runScript(targetScript, ["--desk", desk], root);
  check("first run in empty desk exits 0", res.status === 0, res.stderr);
  check("reports missing KEEP.md, RULINGS.md, DECISIONS.md",
    res.stdout.includes("KEEP.md") && res.stdout.includes("RULINGS.md") && res.stdout.includes("DECISIONS.md") && res.stdout.includes("START-HERE.md"));
  check("does not create KEEP.md, RULINGS.md or DECISIONS.md",
    !fs.existsSync(path.join(desk, "KEEP.md")) &&
    !fs.existsSync(path.join(desk, "RULINGS.md")) &&
    !fs.existsSync(path.join(desk, "DECISIONS.md")));

  let allDirsOk = true;
  let allReadmesOk = true;
  let allMatchFoldersDir = true;
  for (const name of FOLDERS) {
    const dp = path.join(desk, name);
    const rp = path.join(dp, "README.md");
    if (!fs.existsSync(dp) || !fs.statSync(dp).isDirectory()) allDirsOk = false;
    if (!fs.existsSync(rp)) {
      allReadmesOk = false;
      continue;
    }
    const text = fs.readFileSync(rp, "utf8");
    const lineCount = text.replace(/\n$/, "").split("\n").length;
    if (lineCount > 8 || text.includes("\r\n")) allReadmesOk = false;
    const refPath = path.join(foldersDir, name + ".md");
    if (fs.existsSync(refPath)) {
      // Git on Windows may give the kit's own files other line ends.
      if (fs.readFileSync(refPath, "utf8").replace(/\r\n/g, "\n") !== text) allMatchFoldersDir = false;
    }
  }
  check("all 12 folders created", allDirsOk);
  check("each folder has a README.md of at most 8 lines with LF endings", allReadmesOk);
  check("each README matches system/folders/*.md", allMatchFoldersDir);
  check("memory/INDEX.md exists and is empty",
    fs.existsSync(path.join(desk, "memory", "INDEX.md")) && fs.statSync(path.join(desk, "memory", "INDEX.md")).size === 0);
  check("state/LOG.md exists and is empty",
    fs.existsSync(path.join(desk, "state", "LOG.md")) && fs.statSync(path.join(desk, "state", "LOG.md")).size === 0);

  // 5. Second run changes nothing and says so.
  const hashesBefore = hashTree(desk);
  res = runScript(targetScript, ["--desk", desk], root);
  const hashesAfter = hashTree(desk);
  check("second run exits 0", res.status === 0, res.stderr);
  check("second run says nothing changed", res.stdout.includes("nothing changed"));
  check("second run leaves every file byte-for-byte unchanged", JSON.stringify(hashesBefore) === JSON.stringify(hashesAfter));

  // 6. Planted user files stay untouched byte-for-byte and are named.
  const plantedDesk = path.join(root, "planted desk");
  fs.mkdirSync(path.join(plantedDesk, "orders"), { recursive: true });
  fs.mkdirSync(path.join(plantedDesk, "memory"), { recursive: true });
  fs.mkdirSync(path.join(plantedDesk, "state"), { recursive: true });
  fs.writeFileSync(path.join(plantedDesk, "orders", "README.md"), "my own orders readme\n");
  fs.writeFileSync(path.join(plantedDesk, "orders", "0001-custom.md"), "my custom order\n");
  fs.writeFileSync(path.join(plantedDesk, "memory", "INDEX.md"), "- [fact](fact.md): stays here\n");
  fs.writeFileSync(path.join(plantedDesk, "state", "LOG.md"), "2030-03-04T09:00:00+00:00 | note | test | stays\n");
  fs.writeFileSync(path.join(plantedDesk, "KEEP.md"), "# KEEP\n");
  fs.writeFileSync(path.join(plantedDesk, "RULINGS.md"), "# Rulings\n");
  fs.writeFileSync(path.join(plantedDesk, "DECISIONS.md"), "# Waiting for you\n");
  const plantedHashesBefore = hashTree(plantedDesk);

  res = runScript(targetScript, ["--desk", plantedDesk], root);
  check("run with planted files exits 0", res.status === 0, res.stderr);
  check("names kept existing files", res.stdout.includes("kept existing file: orders/README.md") && res.stdout.includes("kept existing file: memory/INDEX.md"));
  check("no missing root-file note when KEEP/RULINGS/DECISIONS exist", !res.stdout.includes("note: missing"));
  let plantedIntact = true;
  for (const [rel, expected] of Object.entries(plantedHashesBefore)) {
    if (sha256(path.join(plantedDesk, rel)) !== expected) plantedIntact = false;
  }
  check("all planted files are byte-for-byte unchanged", plantedIntact);

  // 7. File where a folder should be -> stops and exits 2.
  const collideDesk = path.join(root, "collide desk");
  fs.mkdirSync(collideDesk);
  fs.writeFileSync(path.join(collideDesk, "orders"), "not a folder\n");
  res = runScript(targetScript, ["--desk", collideDesk], root);
  check("file where a folder should be exits 2", res.status === 2, "status=" + res.status);
  check("file collision creates no other folders", !fs.existsSync(path.join(collideDesk, "done")));

  // 8. Symlink pointing outside the desk -> stops and exits 2.
  const outsideDir = path.join(root, "outside");
  fs.mkdirSync(outsideDir);
  const linkDesk = path.join(root, "link desk");
  fs.mkdirSync(linkDesk);
  let linkCreated = false;
  try {
    fs.symlinkSync(outsideDir, path.join(linkDesk, "letters"), "dir");
    linkCreated = true;
  } catch (_err) {
    console.log("  note  symlink test skipped on this platform");
  }
  if (linkCreated) {
    res = runScript(targetScript, ["--desk", linkDesk], root);
    check("symlink pointing outside desk exits 2", res.status === 2, "status=" + res.status);
    check("nothing written into outside target", fs.readdirSync(outsideDir).length === 0);
  }

  // 9. Folder that cannot be written -> stops and exits 2 (POSIX non-root).
  if (process.platform !== "win32" && typeof process.getuid === "function" && process.getuid() !== 0) {
    const roDesk = path.join(root, "readonly desk");
    fs.mkdirSync(path.join(roDesk, "orders"), { recursive: true });
    fs.chmodSync(path.join(roDesk, "orders"), 0o555);
    chmodRestore.push(path.join(roDesk, "orders"));
    res = runScript(targetScript, ["--desk", roDesk], root);
    check("unwritable folder exits 2", res.status === 2, "status=" + res.status);
  }
} finally {
  for (const p of chmodRestore) {
    try {
      fs.chmodSync(p, 0o755);
    } catch (_err) {
      // ignore
    }
  }
  fs.rmSync(root, { recursive: true, force: true });
}

if (planted) {
  console.log("This run had a planted fault, so it must FAIL.");
}
console.log("make-folders" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
process.exit(failed ? 1 : 0);
