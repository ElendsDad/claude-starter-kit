// Keeps letters/, numbered notes between sessions.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HELP = [
  "letters.cjs: keep letters/, numbered notes between sessions.",
  "Use: node letters.cjs [--desk DIR] new --from A --to B --about T [--needs answer|nothing] [--answers NNNN] [--file F] | list | read N | waiting",
  "New takes letter text only from --file or standard input, never from the command line.",
  "Read marks a letter read; waiting lists letters that need an answer and have none.",
  "Never leaves the desk, never follows outside links, never starts another program, never sends anything.",
].join("\n");

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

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

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === "EPERM"; }
}

function withLock(desk, lockRel, fn) {
  const sp = safePath(desk, lockRel);
  if (sp.err) return { err: sp.err, code: 2 };
  try {
    fs.mkdirSync(path.dirname(sp.full), { recursive: true });
  } catch (err) {
    return { err: err.message, code: 2 };
  }
  const deadline = Date.now() + 10000;
  let acquired = false;
  while (!acquired) {
    try {
      const fd = fs.openSync(sp.full, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, time: Date.now() }));
      fs.closeSync(fd);
      acquired = true;
    } catch (err) {
      if (err.code !== "EEXIST") return { err: err.message, code: 2 };
      try {
        const raw = fs.readFileSync(sp.full, "utf8");
        const st = fs.statSync(sp.full);
        let stale = false;
        try {
          const info = JSON.parse(raw);
          if (!isPidAlive(info.pid)) stale = true;
        } catch {
          if (Date.now() - st.mtimeMs > 2000) stale = true;
        }
        if (stale) {
          try { fs.unlinkSync(sp.full); } catch { /* raced */ }
          continue;
        }
      } catch { continue; }
      if (Date.now() > deadline) return { err: "could not acquire lock " + lockRel, code: 2 };
      sleepMs(20 + Math.floor(Math.random() * 30));
    }
  }
  try {
    return fn();
  } finally {
    try { fs.unlinkSync(sp.full); } catch { /* ignore */ }
  }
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

function createExclusive(fullPath, content) {
  const dir = path.dirname(fullPath);
  const tmp = path.join(dir, `.tmp-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
  try {
    const fd = fs.openSync(tmp, "wx", 0o644);
    try {
      fs.writeSync(fd, content, 0, "utf8");
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
  } catch (err) {
    return { err: err.message };
  }
  try {
    fs.linkSync(tmp, fullPath);
    fs.unlinkSync(tmp);
    return { ok: true };
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    if (err.code === "EEXIST") return { exists: true };
    // Fallback where hard links are unsupported
    if (err.code === "EPERM" || err.code === "ENOTSUP" || err.code === "EXDEV") {
      try {
        const wfd = fs.openSync(fullPath, "wx", 0o644);
        try {
          fs.writeSync(wfd, content, 0, "utf8");
          fs.fsyncSync(wfd);
        } finally {
          fs.closeSync(wfd);
        }
        return { ok: true };
      } catch (e2) {
        if (e2.code === "EEXIST") return { exists: true };
        return { err: e2.message };
      }
    }
    return { err: err.message };
  }
}

function appendLog(desk, time, kind, name, words) {
  const sp = safePath(desk, "state", "LOG.md");
  if (sp.err) return;
  fs.mkdirSync(path.dirname(sp.full), { recursive: true });
  const clean = (s) => String(s || "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
  fs.appendFileSync(sp.full, `${clean(time)} | ${clean(kind)} | ${clean(name)} | ${clean(words)}\n`, "utf8");
}

function parseHead(rawText) {
  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = text.split("\n");
  if (lines[0] !== "---") return { err: "missing opening ---" };
  let closeIdx = -1;
  for (let i = 1; i < lines.length; i++) {
    if (lines[i] === "---") { closeIdx = i; break; }
  }
  if (closeIdx < 0) return { err: "missing closing ---" };
  const entries = [];
  const map = {};
  for (let i = 1; i < closeIdx; i++) {
    const line = lines[i];
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon <= 0) return { err: "bad head line: " + line };
    const key = line.slice(0, colon).trim();
    if (!key) return { err: "empty head key" };
    const rest = line.slice(colon + 1);
    if (rest.length > 0 && rest[0] !== " ") return { err: "head line needs colon and space: " + line };
    const val = rest.length ? rest.slice(1) : "";
    entries.push([key, val]);
    map[key] = val;
  }
  const body = lines.slice(closeIdx + 1).join("\n");
  return { entries, map, body };
}

function formatHead(entries, body) {
  const lines = ["---"];
  for (const [k, v] of entries) {
    lines.push(v === "" ? `${k}: ` : `${k}: ${v}`);
  }
  lines.push("---");
  return lines.join("\n") + "\n" + body.replace(/^\n?/, "\n");
}

function padId(n) {
  const m = /^0*(\d+)$/.exec(String(n || "").trim());
  if (!m) return null;
  return m[1].padStart(4, "0");
}

function slugify(s, fallback) {
  const out = String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 24);
  return out || fallback;
}

function oneLine(s) {
  return String(s == null ? "" : s).replace(/\r?\n/g, " ").trim();
}

function scanLetterDir(desk, relDir, strict) {
  const sp = safePath(desk, relDir);
  if (sp.err) return { err: sp.err };
  if (!fs.existsSync(sp.full)) return { exists: false, letters: [], unreadable: [] };
  let names;
  try {
    names = fs.readdirSync(sp.full);
  } catch (err) {
    return { err: err.message };
  }
  const letters = [];
  const unreadable = [];
  for (const name of names.sort()) {
    if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
    const fp = safePath(desk, relDir, name);
    if (fp.err) {
      unreadable.push({ file: `${relDir}/${name}`, err: fp.err });
      continue;
    }
    let raw;
    try {
      const st = fs.statSync(fp.full);
      if (!st.isFile()) continue;
      raw = fs.readFileSync(fp.full, "utf8");
    } catch (err) {
      unreadable.push({ file: `${relDir}/${name}`, err: err.message });
      continue;
    }
    const parsed = parseHead(raw);
    if (parsed.err) {
      if (strict) unreadable.push({ file: `${relDir}/${name}`, err: parsed.err });
      continue;
    }
    const m = parsed.map;
    const looksLikeLetter = "from" in m && "to" in m && "needs" in m;
    if (!strict && !looksLikeLetter) continue;
    const id = padId(m.id);
    if (!id || !m.from || !m.to || (m.needs !== "answer" && m.needs !== "nothing")) {
      unreadable.push({ file: `${relDir}/${name}`, err: "missing or invalid letter head fields (id, from, to, needs)" });
      continue;
    }
    letters.push({
      file: `${relDir}/${name}`,
      name,
      id,
      num: Number(id),
      entries: parsed.entries,
      map: m,
      body: parsed.body,
    });
  }
  return { exists: true, letters, unreadable };
}

function maxLetterNumber(desk) {
  let max = 0;
  for (const dir of ["letters", "archive", "archive/letters"]) {
    const sp = safePath(desk, dir);
    if (sp.err) return { err: sp.err };
    if (!fs.existsSync(sp.full)) continue;
    let names;
    try { names = fs.readdirSync(sp.full); }
    catch (err) { return { err: err.message }; }
    for (const name of names) {
      if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
      const m = /^(\d{4})-/.exec(name);
      if (!m) continue;
      if (dir === "archive") {
        const fp = safePath(desk, dir, name);
        if (fp.err) continue;
        try {
          const parsed = parseHead(fs.readFileSync(fp.full, "utf8"));
          if (parsed.err || !("from" in parsed.map && "to" in parsed.map && "needs" in parsed.map)) continue;
        } catch { continue; }
      }
      const n = Number(m[1]);
      if (n > max) max = n;
    }
  }
  return { max };
}

function allAnsweredIds(desk) {
  const answered = new Set();
  for (const dir of ["letters", "archive", "archive/letters"]) {
    const scan = scanLetterDir(desk, dir, false);
    if (scan.err) continue;
    for (const l of scan.letters) {
      const ans = padId(l.map.answers);
      if (ans) answered.add(ans);
    }
  }
  return answered;
}

function cmdNew(desk, clock, opts, extraPos) {
  if (opts.body !== undefined || opts.text !== undefined || opts.message !== undefined || extraPos.length > 0) {
    console.log("Refused: letter text must come from --file or standard input, never from the command line.");
    return 1;
  }
  const from = oneLine(opts.from);
  const to = oneLine(opts.to);
  const about = oneLine(opts.about);
  const needs = oneLine(opts.needs || "nothing");
  const answersRaw = oneLine(opts.answers || "");
  if (!from || !to || !about) {
    console.log("Missing field: new needs --from, --to, and --about.");
    return 1;
  }
  if (needs !== "answer" && needs !== "nothing") {
    console.log("Invalid --needs: use answer or nothing.");
    return 1;
  }
  let answers = "";
  if (answersRaw) {
    answers = padId(answersRaw);
    if (!answers) {
      console.log("Invalid --answers: use a letter number like 0003.");
      return 1;
    }
  }

  let body;
  if (opts.file) {
    const fp = safePath(desk, opts.file);
    if (fp.err) {
      console.log("Could not read --file: " + fp.err);
      return 2;
    }
    try {
      body = fs.readFileSync(fp.full, "utf8");
    } catch (err) {
      console.log("Could not read --file: " + err.message);
      return 2;
    }
  } else {
    if (process.stdin.isTTY) {
      console.log("No letter text: pass --file PATH or pipe text on standard input.");
      return 1;
    }
    try {
      body = fs.readFileSync(0, "utf8");
    } catch (err) {
      console.log("Could not read standard input: " + err.message);
      return 2;
    }
  }

  body = body.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  if (!body.trim()) {
    console.log("Nothing there: letter text is empty.");
    return 1;
  }
  if (!body.endsWith("\n")) body += "\n";

  const res = withLock(desk, "state/letters.lock", () => {
    const spDir = safePath(desk, "letters");
    if (spDir.err) return { err: spDir.err, code: 2 };
    try {
      fs.mkdirSync(spDir.full, { recursive: true });
    } catch (err) {
      return { err: err.message, code: 2 };
    }
    const mx = maxLetterNumber(desk);
    if (mx.err) return { err: mx.err, code: 2 };

    const sFrom = slugify(from, "from");
    const sTo = slugify(to, "to");
    const sAbout = slugify(about, "note");

    for (let num = mx.max + 1; num <= 9999; num++) {
      const id = String(num).padStart(4, "0");
      const filename = `${id}-${sFrom}-${sTo}-${sAbout}.md`;
      const target = safePath(desk, "letters", filename);
      if (target.err) return { err: target.err, code: 2 };
      const entries = [
        ["id", id],
        ["from", from],
        ["to", to],
        ["time", clock.iso],
        ["needs", needs],
        ["about", about],
        ["read", ""],
        ["answers", answers],
      ];
      const content = formatHead(entries, body);
      const cr = createExclusive(target.full, content);
      if (cr.exists) continue;
      if (cr.err) return { err: cr.err, code: 2 };
      appendLog(desk, clock.iso, "letter", id, `new from ${from} to ${to}: ${about}`);
      return { ok: true, id, rel: `letters/${filename}` };
    }
    return { err: "letter number limit reached", code: 2 };
  });

  if (res.err) {
    console.log("Could not write letter: " + res.err);
    return res.code || 2;
  }
  console.log(`All well: wrote ${res.rel} (${res.id}).`);
  return 0;
}

function cmdList(desk) {
  const scan = scanLetterDir(desk, "letters", true);
  if (scan.err) {
    console.log("Could not read letters/: " + scan.err);
    return 2;
  }
  if (!scan.exists) {
    console.log("Nothing there: no letters/ folder in this desk.");
    return 0;
  }
  const letters = scan.letters.sort((a, b) => a.num - b.num);
  if (letters.length === 0 && scan.unreadable.length === 0) {
    console.log("Nothing there: no letters.");
    return 0;
  }
  if (scan.unreadable.length > 0) {
    for (const u of scan.unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    for (const l of letters) {
      console.log(`${l.id} | ${l.map.time || ""} | ${l.map.from} -> ${l.map.to} | needs:${l.map.needs} | read:${l.map.read ? "yes" : "no"} | ${l.map.about || ""}`);
    }
    return 2;
  }
  console.log(`All well: ${letters.length} letter(s).`);
  for (const l of letters) {
    console.log(`${l.id} | ${l.map.time || ""} | ${l.map.from} -> ${l.map.to} | needs:${l.map.needs} | read:${l.map.read ? "yes" : "no"} | ${l.map.about || ""}`);
  }
  return 0;
}

function cmdRead(desk, clock, numArg) {
  const id = padId(numArg);
  if (!id) {
    console.log("Invalid number: use letters.cjs read NUMBER (for example 0003).");
    return 1;
  }
  const scan = scanLetterDir(desk, "letters", true);
  if (scan.err) {
    console.log("Could not read letters/: " + scan.err);
    return 2;
  }
  if (!scan.exists) {
    console.log(`Nothing there: no letter ${id}.`);
    return 1;
  }
  const badMatch = scan.unreadable.find((u) => path.basename(u.file).startsWith(id + "-"));
  if (badMatch) {
    console.log(`Could not read ${badMatch.file}: ${badMatch.err}`);
    return 2;
  }
  const letter = scan.letters.find((l) => l.id === id);
  if (!letter) {
    console.log(`Nothing there: no letter ${id}.`);
    return 1;
  }

  let readTime = letter.map.read;
  if (!readTime) {
    readTime = clock.iso;
    let updated = false;
    const newEntries = letter.entries.map(([k, v]) => {
      if (k === "read") { updated = true; return ["read", readTime]; }
      return [k, v];
    });
    if (!updated) newEntries.push(["read", readTime]);
    const wr = atomicWrite(desk, letter.file, formatHead(newEntries, letter.body));
    if (wr.err) {
      console.log("Could not read or update " + letter.file + ": " + wr.err);
      return 2;
    }
    appendLog(desk, clock.iso, "letter", id, "read");
  }

  console.log(`All well: letter ${id} from ${letter.map.from} to ${letter.map.to} (read ${readTime}).`);
  process.stdout.write(letter.body.replace(/^\n/, ""));
  if (!letter.body.endsWith("\n")) process.stdout.write("\n");
  return 0;
}

function cmdWaiting(desk) {
  const scan = scanLetterDir(desk, "letters", true);
  if (scan.err) {
    console.log("Could not read letters/: " + scan.err);
    return 2;
  }
  if (!scan.exists) {
    console.log("Nothing there: no letters/ folder in this desk.");
    return 0;
  }
  if (scan.unreadable.length > 0) {
    for (const u of scan.unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    return 2;
  }
  const answered = allAnsweredIds(desk);
  const waiting = scan.letters
    .filter((l) => l.map.needs === "answer" && !answered.has(l.id))
    .sort((a, b) => a.num - b.num);

  if (waiting.length === 0) {
    console.log("Nothing there: no letters waiting for an answer.");
    return 0;
  }
  console.log(`All well: ${waiting.length} letter(s) waiting for an answer.`);
  for (const l of waiting) {
    console.log(`${l.id} | ${l.map.time || ""} | ${l.map.from} -> ${l.map.to} | read:${l.map.read ? "yes" : "no"} | ${l.map.about || ""}`);
  }
  return 0;
}

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { opts.help = true; continue; }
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
  const { opts, pos } = parsed;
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
  const cmd = pos[0] || "list";
  if (cmd === "new") process.exit(cmdNew(deskRes.desk, clock, opts, pos.slice(1)));
  if (cmd === "list") process.exit(cmdList(deskRes.desk));
  if (cmd === "read") {
    process.exitCode = cmdRead(deskRes.desk, clock, pos[1]); // no exit() here: a long letter must reach the pipe whole
    return;
  }
  if (cmd === "waiting") process.exit(cmdWaiting(deskRes.desk));
  console.log("Unknown command: " + cmd + ". Use --help.");
  process.exit(1);
}

main();
