// Builds tools/TOOLS.md from the programs in tools/ and runs self-tests only with --test.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const { spawnSync } = require("child_process");

const HELP = [
  "tools-list.cjs: build the table in tools/TOOLS.md from the programs in tools/. What you wrote there stays.",
  "Use: node tools-list.cjs [--desk DIR] [--test]",
  "Lists each program name, first help line, whether it has a self-test, and when that last passed.",
  "Runs self-tests only with --test; never runs the programs themselves to read their help.",
  "Never leaves the desk, never follows outside links, never sends anything.",
].join("\n");

function getClock(nowArg) {
  if (nowArg) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})([+-]\d{2}:\d{2}|Z)$/.exec(nowArg.trim());
    const ms = Date.parse(nowArg.trim());
    if (!m || Number.isNaN(ms)) return { err: "invalid --now time: " + nowArg };
    const off = m[3] === "Z" ? "+00:00" : m[3];
    return { iso: m[1] + "T" + m[2] + off, day: m[1], ms };
  }
  const d = new Date();
  const pad = (n) => String(n).padStart(2, "0");
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const iso = `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return { iso, day, ms: d.getTime() };
}

function resolveDesk(raw) {
  try {
    const target = path.resolve(raw || process.cwd());
    const st = fs.statSync(target);
    if (!st.isDirectory()) return { err: "desk is not a folder" };
    return { desk: fs.realpathSync(target) };
  } catch (err) {
    return { err: err.message };
  }
}

function withinDesk(desk, candidate) {
  const rel = path.relative(desk, candidate);
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function safePath(desk, ...parts) {
  const full = path.resolve(desk, ...parts);
  if (!withinDesk(desk, full)) return { err: "path leaves the desk" };
  const rel = path.relative(desk, full);
  let cur = desk;
  for (const seg of rel ? rel.split(path.sep) : []) {
    cur = path.join(cur, seg);
    try {
      const lst = fs.lstatSync(cur);
      if (lst.isSymbolicLink()) {
        let real;
        try { real = fs.realpathSync(cur); } catch { return { err: "link cannot be resolved" }; }
        if (!withinDesk(desk, real)) return { err: "link leads outside the desk" };
      }
    } catch (err) {
      if (err.code === "ENOENT") break;
      return { err: err.message };
    }
  }
  return { full };
}

function atomicWrite(desk, relPath, content) {
  const sp = safePath(desk, relPath);
  if (sp.err) return sp;
  const dir = path.dirname(sp.full);
  try {
    fs.mkdirSync(dir, { recursive: true });
    const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
    const fd = fs.openSync(tmp, "wx", 0o644);
    try {
      fs.writeSync(fd, content, 0, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    fs.renameSync(tmp, sp.full);
    return { full: sp.full };
  } catch (err) {
    return { err: err.message };
  }
}

function appendLog(desk, time, kind, name, words) {
  const sp = safePath(desk, "state", "LOG.md");
  if (sp.err) return;
  try {
    fs.mkdirSync(path.dirname(sp.full), { recursive: true });
    const clean = (s) => String(s || "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
    fs.appendFileSync(sp.full, `${clean(time)} | ${clean(kind)} | ${clean(name)} | ${clean(words)}\n`, "utf8");
  } catch { /* ignore */ }
}

function extractHelpLine(rawText) {
  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = text.split("\n");
  let i = 0;
  if (lines[0] && lines[0].startsWith("#!")) i = 1;
  while (i < lines.length && lines[i].trim() === "") i++;
  if (i >= lines.length) return "";

  const first = lines[i].trim();
  if (first.startsWith("//")) {
    return first.replace(/^\/+\s*/, "").trim();
  }
  if (first.startsWith("#")) {
    return first.replace(/^#+\s*/, "").trim();
  }
  if (first.startsWith("--")) {
    return first.replace(/^-+\s*/, "").trim();
  }
  if (/^REM\s+/i.test(first)) {
    return first.replace(/^REM\s+/i, "").trim();
  }
  if (first.startsWith("::")) {
    return first.replace(/^::\s*/, "").trim();
  }
  if (first.startsWith("/*")) {
    const inline = first.replace(/^\/\*+/, "").replace(/\*+\/$/, "").trim();
    if (inline) return inline;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j].trim();
      if (l.startsWith("*/")) break;
      const cleaned = l.replace(/^\*+\s*/, "").replace(/\*+\/$/, "").trim();
      if (cleaned) return cleaned;
    }
  }
  if (first.startsWith('"""') || first.startsWith("'''")) {
    const q = first.slice(0, 3);
    const rest = first.slice(3).replace(new RegExp(q + "$"), "").trim();
    if (rest) return rest;
    for (let j = i + 1; j < lines.length; j++) {
      const l = lines[j].trim();
      if (l.startsWith(q)) break;
      const cleaned = l.replace(new RegExp(q + "$"), "").trim();
      if (cleaned) return cleaned;
    }
  }

  // Fallback: static HELP string literal without executing any code.
  const helpSingle = /\bHELP\s*=\s*(["'`])([^\n\r]+?)\1/.exec(text);
  if (helpSingle && helpSingle[2].trim()) return helpSingle[2].trim();
  const helpArray = /\bHELP\s*=\s*\[\s*(["'`])([^\n\r]+?)\1/.exec(text);
  if (helpArray && helpArray[2].trim()) return helpArray[2].trim();

  return "";
}

/* Only what stands between these two lines is this program's own. Everything else in TOOLS.md was written by
   somebody and stays, sign by sign. A line that somebody wrote or changed between them is moved below the table. */
const BEGIN = /^<!-- tools-list: begin ([0-9a-f]{16})\b.*-->$/;
const END = "<!-- tools-list: end -->";
const sumOf = (lines) => crypto.createHash("sha256").update(lines.join("\n")).digest("hex").slice(0, 16);

function mergeList(old, table) {
  const block = [`<!-- tools-list: begin ${sumOf(table)}. tools-list.cjs writes this part. Write your own lines below it. -->`, ...table, END];
  const lines = old.split("\n");
  const bare = lines.map((l) => l.replace(/\r$/, ""));
  const end = bare.lastIndexOf(END);
  let begin = end;
  while (begin >= 0 && !BEGIN.test(bare[begin])) begin--;
  if (begin < 0) {
    if (!old.replace(/^\uFEFF/, "").trim()) return { text: "# Tools\n\n" + block.join("\n") + "\n", kept: 0 };
    return { text: old + (old.endsWith("\n") ? "\n" : "\n\n") + block.join("\n") + "\n", kept: 0 };
  }
  const inside = bare.slice(begin + 1, end);
  const changed = sumOf(inside) !== BEGIN.exec(bare[begin])[1];
  const kept = changed ? inside.filter((l) => l.trim() && !table.includes(l) && !/^Updated \d{4}-\d\d-\d\dT\S+\. Run `node "[^"`]*" --test` to run self-tests\.$/.test(l)) : [];
  const after = lines.slice(end + 1);
  return { text: [...lines.slice(0, begin), ...block, ...(kept.length ? ["", ...kept] : []), ...(after.length ? after : [""])].join("\n"), kept: kept.length };
}

function readList(desk) {
  const sp = safePath(desk, "tools", "TOOLS.md");
  if (sp.err) return sp;
  try {
    const raw = fs.readFileSync(sp.full);
    const text = raw.toString("utf8");
    if (!Buffer.from(text, "utf8").equals(raw)) return { err: "it is not plain UTF-8 text, so it stays as it is" };
    return { text };
  } catch (err) {
    return err.code === "ENOENT" ? { text: "" } : { err: err.message };
  }
}

function escapeCell(s) {
  return String(s || "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
}

function loadHistory(desk) {
  const sp = safePath(desk, "state", "tools-list.json");
  if (sp.err) return { err: "state/tools-list.json: " + sp.err };
  try {
    const raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { err: "state/tools-list.json must be a JSON object" };
    }
    return { history: parsed };
  } catch (err) {
    if (err.code === "ENOENT") return { history: {} };
    return { err: "state/tools-list.json: " + err.message };
  }
}

function baseNameOf(filename) {
  const ext = path.extname(filename);
  return ext ? filename.slice(0, -ext.length) : filename;
}

function isSelftestName(filename) {
  return /\.selftest\.[^.]+$/i.test(filename);
}

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { opts.help = true; continue; }
    if (a === "--test") { opts.test = true; continue; }
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (i + 1 >= argv.length) return { err: "missing value for " + a };
      opts[key] = argv[++i];
      continue;
    }
    pos.push(a);
  }
  return { opts, pos };
}

function main() {
  const parsed = parseArgs(process.argv.slice(2));
  if (parsed.err) {
    console.log(parsed.err);
    process.exit(1);
  }
  const { opts } = parsed;
  if (opts.help) {
    console.log(HELP);
    process.exit(0);
  }
  const clock = getClock(opts.now);
  if (clock.err) {
    console.log(clock.err);
    process.exit(1);
  }
  const deskRes = resolveDesk(opts.desk);
  if (deskRes.err) {
    console.log("Could not read desk: " + deskRes.err);
    process.exit(2);
  }
  const desk = deskRes.desk;

  const toolsDir = safePath(desk, "tools");
  if (toolsDir.err) {
    console.log("Could not read tools/: " + toolsDir.err);
    process.exit(2);
  }
  if (!fs.existsSync(toolsDir.full)) {
    console.log("Nothing there: no tools/ folder in this desk.");
    process.exit(0);
  }

  let names;
  try {
    names = fs.readdirSync(toolsDir.full).sort();
  } catch (err) {
    console.log("Could not read tools/: " + err.message);
    process.exit(2);
  }

  const histRes = loadHistory(desk);
  if (histRes.err) {
    console.log("Could not read " + histRes.err);
    process.exit(2);
  }
  const history = histRes.history;

  const unreadable = [];
  const selftestsByBase = new Map();
  const programNames = [];

  for (const name of names) {
    if (name.startsWith(".") || name.includes(".tmp.") || name.toLowerCase() === "tools.md" || name.toLowerCase().endsWith(".md")) {
      continue;
    }
    const fp = safePath(desk, "tools", name);
    if (fp.err) {
      unreadable.push({ file: `tools/${name}`, err: fp.err });
      continue;
    }
    let st;
    try {
      st = fs.statSync(fp.full);
    } catch (err) {
      unreadable.push({ file: `tools/${name}`, err: err.message });
      continue;
    }
    if (!st.isFile()) continue;
    if (isSelftestName(name)) {
      const base = name.replace(/\.selftest\.[^.]+$/i, "");
      selftestsByBase.set(base, { name, full: fp.full });
    } else {
      programNames.push({ name, full: fp.full, base: baseNameOf(name) });
    }
  }

  if (unreadable.length > 0) {
    for (const u of unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    process.exit(2);
  }
  if (programNames.length === 0) {
    console.log("Nothing there: no programs in tools/.");
    process.exit(0);
  }

  const rows = [];
  const failedTests = [];

  for (const prog of programNames) {
    let raw;
    try {
      raw = fs.readFileSync(prog.full, "utf8");
    } catch (err) {
      unreadable.push({ file: `tools/${prog.name}`, err: err.message });
      continue;
    }
    const helpLine = extractHelpLine(raw) || "(no help line)";
    const testInfo = selftestsByBase.get(prog.base) || null;
    let lastPassed = testInfo ? (history[prog.name] || "never") : "none";

    if (opts.test && testInfo) {
      if (/\.(cjs|js|mjs)$/i.test(testInfo.name)) {
        const res = spawnSync(process.execPath, [testInfo.full], {
          cwd: desk,
          encoding: "utf8",
          timeout: 60000,
        });
        if (!res.error && res.status === 0) {
          lastPassed = clock.iso;
          history[prog.name] = clock.iso;
        } else {
          failedTests.push(prog.name);
        }
      } else {
        failedTests.push(prog.name + " (non-Node self-test not run)");
      }
    }

    rows.push({
      name: prog.name,
      help: helpLine,
      selftest: testInfo ? `yes (${testInfo.name})` : "no",
      lastPassed,
    });
  }

  if (unreadable.length > 0) {
    for (const u of unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    process.exit(2);
  }

  const mdLines = [
    `Updated ${clock.iso}. Run \`node "${path.relative(desk, __filename).split(path.sep).join("/")}" --test\` to run self-tests.`,
    "",
    "| Program | Help | Self-test | Last passed |",
    "| --- | --- | --- | --- |",
  ];
  for (const r of rows) {
    mdLines.push(`| \`${escapeCell(r.name)}\` | ${escapeCell(r.help)} | ${escapeCell(r.selftest)} | ${escapeCell(r.lastPassed)} |`);
  }
  const had = readList(desk);
  if (had.err) {
    console.log("Could not read tools/TOOLS.md: " + had.err);
    process.exit(2);
  }
  const { text: mdContent, kept } = mergeList(had.text, mdLines);

  const wrHist = atomicWrite(desk, "state/tools-list.json", JSON.stringify(history, null, 2) + "\n");
  if (wrHist.err) {
    console.log("Could not read or write state/tools-list.json: " + wrHist.err);
    process.exit(2);
  }
  const wrMd = atomicWrite(desk, "tools/TOOLS.md", mdContent);
  if (wrMd.err) {
    console.log("Could not read or write tools/TOOLS.md: " + wrMd.err);
    process.exit(2);
  }
  appendLog(desk, clock.iso, "note", "tools/TOOLS.md", `listed ${rows.length} tool(s)`);

  if (failedTests.length > 0) {
    console.log(`Test failed: ${failedTests.join(", ")}. Wrote tools/TOOLS.md with ${rows.length} tool(s).`);
    process.exit(1);
  }
  console.log(`All well: wrote tools/TOOLS.md with ${rows.length} tool(s).` + (kept ? ` ${kept} line(s) written by hand inside the table now stand below it.` : ""));
  process.exit(0);
}

main();
