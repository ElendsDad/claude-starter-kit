// Keeps DECISIONS.md, the one list of items waiting for the person.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HELP = [
  "waiting.cjs: keep DECISIONS.md, the one list of items waiting for the person.",
  "Use: node waiting.cjs [--desk DIR] list | add --title T --question Q --options O --pick P --waits W [--minutes N] [--day YYYY-MM-DD] | answered TITLE",
  "List puts late and heavy items first and prints the sum of the minutes.",
  "Answered moves the item word for word to archive/ and reminds you about RULINGS.md.",
  "Never writes RULINGS.md, never touches hand-written text, never leaves the desk, never sends anything.",
].join("\n");

const FIELD_KEYS = [
  "Question",
  "Options",
  "I would pick",
  "What waits",
  "Minutes",
  "Day",
  "Since",
];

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

function validDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const da = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, da));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === da;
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

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === "EPERM"; }
}

function withLock(desk, lockRel, fn) {
  const sp = safePath(desk, lockRel);
  if (sp.err) return { err: sp.err, code: 2 };
  const dir = path.dirname(sp.full);
  try {
    fs.mkdirSync(dir, { recursive: true });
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
        const age = Date.now() - st.mtimeMs;
        let stale = false;
        try {
          const info = JSON.parse(raw);
          if (!isPidAlive(info.pid)) stale = true;
        } catch {
          if (age > 2000) stale = true;
        }
        if (stale) {
          try { fs.unlinkSync(sp.full); } catch { /* raced */ }
          continue;
        }
      } catch { /* vanished */ continue; }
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

function appendLog(desk, time, kind, name, words) {
  const sp = safePath(desk, "state", "LOG.md");
  if (sp.err) return;
  fs.mkdirSync(path.dirname(sp.full), { recursive: true });
  const clean = (s) => String(s || "").replace(/\r?\n/g, " ").replace(/\|/g, "\\|").trim();
  const line = `${clean(time)} | ${clean(kind)} | ${clean(name)} | ${clean(words)}\n`;
  fs.appendFileSync(sp.full, line, "utf8");
}

function slugify(s) {
  const out = String(s || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
  return out || "item";
}

function oneLine(s) {
  return String(s == null ? "" : s).replace(/\r?\n/g, " ").trim();
}

function parseDecisions(rawText) {
  const text = rawText.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = text.split("\n");
  if (lines[0] === "---") {
    let closed = false;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i] === "---") { closed = true; break; }
    }
    if (!closed) return { err: "broken head in DECISIONS.md (no closing ---)" };
  }

  // Split into preamble + ## sections while keeping raw text verbatim.
  const headingIdx = [];
  for (let i = 0; i < lines.length; i++) {
    if (/^## /.test(lines[i])) headingIdx.push(i);
  }
  const preamble = headingIdx.length ? lines.slice(0, headingIdx[0]).join("\n") : text;
  const blocks = [];
  for (let h = 0; h < headingIdx.length; h++) {
    const start = headingIdx[h];
    const end = h + 1 < headingIdx.length ? headingIdx[h + 1] : lines.length;
    const blockLines = lines.slice(start, end);
    const raw = blockLines.join("\n");
    const title = blockLines[0].slice(3).trim();
    const isExample = /^Example\b/i.test(title);
    const fields = {};
    const errors = [];
    let fieldCount = 0;
    let lastFieldIdx = 0;

    if (!isExample) {
      for (let i = 1; i < blockLines.length; i++) {
        const line = blockLines[i];
        let matched = false;
        for (const key of FIELD_KEYS) {
          const prefix = `- ${key}:`;
          if (line.startsWith(prefix)) {
            matched = true;
            fieldCount++;
            lastFieldIdx = i;
            const after = line.slice(prefix.length);
            if (after.length > 0 && after[0] !== " ") {
              errors.push(`malformed field "${key}" in "${title}"`);
            } else {
              fields[key] = after.trim();
            }
            break;
          }
          if (line.trim() === `- ${key}` || line.startsWith(`- ${key} `)) {
            matched = true;
            fieldCount++;
            lastFieldIdx = i;
            errors.push(`half-written field "${key}" in "${title}"`);
            break;
          }
        }
        if (!matched && /^(?:-\s*)?Answer:/i.test(line.trim())) {
          lastFieldIdx = i;
        } else if (!matched && /^- $/.test(line)) {
          fieldCount++;
          lastFieldIdx = i;
          errors.push(`half-written bullet in "${title}"`);
        }
      }
    }

    const isItem = !isExample && fieldCount > 0;
    let itemRaw = raw;
    let trailingRaw = "";
    if (isItem && lastFieldIdx > 0 && lastFieldIdx + 1 < blockLines.length) {
      const restLines = blockLines.slice(lastFieldIdx + 1);
      if (restLines.some((l) => l.trim() !== "")) {
        itemRaw = blockLines.slice(0, lastFieldIdx + 1).join("\n");
        trailingRaw = restLines.join("\n").replace(/^\n+/, "");
      }
    }
    let minutes = 0;
    let day = "";
    if (isItem) {
      if (!fields.Question) errors.push(`missing or empty Question in "${title}"`);
      // Empty is the form for "none". The word itself is meant the same way.
      for (const key of ["Minutes", "Day"]) if (/^none\.?$/i.test(fields[key] || "")) fields[key] = "";
      if (fields.Minutes !== undefined && fields.Minutes !== "") {
        if (!/^\d+$/.test(fields.Minutes)) {
          errors.push(`invalid Minutes "${fields.Minutes}" in "${title}"`);
        } else {
          minutes = Number(fields.Minutes);
        }
      }
      if (fields.Day !== undefined && fields.Day !== "") {
        if (!validDay(fields.Day)) {
          errors.push(`invalid Day "${fields.Day}" in "${title}"`);
        } else {
          day = fields.Day;
        }
      }
    }

    blocks.push({
      index: h,
      title,
      raw,
      itemRaw,
      trailingRaw,
      isExample,
      isItem,
      fields,
      minutes,
      day,
      errors,
    });
  }
  return { preamble, blocks };
}

// A question outside the form is counted by nobody. "Nothing waits" would then be untrue, so say it.
function notCounted(text) {
  const [top, ...items] = text.replace(/\r/g, "").split(/^## /m);
  const loose = top.split("\n").filter((l) => /^\s*([-*]|\d+[.)])\s+\S/.test(l) || /\?\s*$/.test(l)).length;
  const bare = items.filter((b) => !/^Example\b/i.test(b) && !/^- (Question|Options|I would pick|What waits|Minutes|Day|Since)\b/m.test(b) && b.includes("?")).length;
  if (!loose && !bare) return "";
  return "DECISIONS.md holds " + [loose && loose + " line(s) above the first item", bare && bare + " question(s) without a line \"- Question: \""].filter(Boolean).join(" and ") +
    " that no program counts. Give each question the form of FORMS.md.";
}

function readDecisions(desk) {
  const sp = safePath(desk, "DECISIONS.md");
  if (sp.err) return { err: sp.err, code: 2 };
  try {
    const raw = fs.readFileSync(sp.full, "utf8");
    const parsed = parseDecisions(raw);
    if (parsed.err) return { err: parsed.err, code: 2 };
    return { exists: true, full: sp.full, loose: notCounted(raw), ...parsed };
  } catch (err) {
    if (err.code === "ENOENT") return { exists: false, full: sp.full, preamble: "", blocks: [] };
    return { err: err.message, code: 2 };
  }
}

function cmdList(desk, clock) {
  const res = readDecisions(desk);
  if (res.err) {
    console.log("Could not read DECISIONS.md: " + res.err);
    return 2;
  }
  if (!res.exists) {
    console.log("Nothing there: no DECISIONS.md in this desk.");
    return 0;
  }
  const items = res.blocks.filter((b) => b.isItem);
  const broken = items.filter((b) => b.errors.length > 0);
  // An item that is not in order hides no other one, and is itself still shown.
  for (const b of broken) for (const e of b.errors) console.log("Could not read item: " + e + ". The form stands in FORMS.md; Day and Minutes may stay empty.");
  if (res.loose) console.log("Not all is counted: " + res.loose);
  if (items.length === 0 && res.loose) return 1;
  if (items.length === 0) {
    console.log("Nothing there: no waiting items in DECISIONS.md.");
    return 0;
  }

  const today = clock.day;
  const rank = (b) => {
    if (b.day && b.day < today) return 0; // late
    if (b.day && b.day === today) return 1; // due today
    return 2; // upcoming or undated
  };
  const sorted = items.slice().sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    if (ra === 0 && a.day !== b.day) return a.day < b.day ? -1 : 1; // most overdue first
    if (a.minutes !== b.minutes) return b.minutes - a.minutes; // heaviest first
    if (a.day !== b.day) {
      if (!a.day) return 1;
      if (!b.day) return -1;
      return a.day < b.day ? -1 : 1;
    }
    return a.index - b.index;
  });

  const totalMinutes = sorted.reduce((acc, b) => acc + b.minutes, 0);
  const lateCount = sorted.filter((b) => b.day && b.day < today).length;
  console.log(`${broken.length ? `Not all could be read (${broken.length} of ${sorted.length})` : "All well"}: ${sorted.length} waiting, ${totalMinutes} minutes total (${lateCount} late).`);
  for (const b of sorted) {
    const tag = b.errors.length ? "CHECK" : b.day && b.day < today ? "LATE" : b.day === today ? "DUE" : "OPEN";
    const dayStr = b.day || "none";
    const pick = b.fields["I would pick"] || "none";
    const waits = b.fields["What waits"] || "none";
    console.log(`[${tag}] ${b.title} | ${b.minutes}m | day:${dayStr} | Q: ${b.fields.Question || "?"} | Pick: ${pick} | Waits: ${waits}`);
  }
  return broken.length ? 2 : 0;
}

function cmdAdd(desk, clock, opts) {
  const title = oneLine(opts.title || opts.item);
  const question = oneLine(opts.question);
  const options = oneLine(opts.options);
  const pick = oneLine(opts.pick || opts["our-pick"]);
  const waits = oneLine(opts.waits || opts["what-waits"]);
  const minRaw = opts.minutes !== undefined ? String(opts.minutes).trim() : "0";
  const day = oneLine(opts.day || "");

  if (!title || !question || !options || !pick || !waits) {
    console.log("Missing field: add needs --title, --question, --options, --pick, and --waits.");
    return 1;
  }
  if (/^Example\b/i.test(title)) {
    console.log("Refused: an item title cannot begin with Example.");
    return 1;
  }
  if (!/^\d+$/.test(minRaw)) {
    console.log("Invalid --minutes: must be a whole number of minutes.");
    return 1;
  }
  if (day && !validDay(day)) {
    console.log("Invalid --day: use YYYY-MM-DD.");
    return 1;
  }

  const block = [
    `## ${title}`,
    "",
    `- Question: ${question}`,
    `- Options: ${options}`,
    `- I would pick: ${pick}`,
    `- What waits: ${waits}`,
    `- Minutes: ${Number(minRaw)}`,
    `- Day: ${day}`,
    `- Since: ${clock.iso}`,
  ].join("\n");

  const result = withLock(desk, "state/waiting.lock", () => {
    const res = readDecisions(desk);
    if (res.err) return { err: res.err, code: 2 };
    const dup = res.blocks.find((b) => b.isItem && b.title.toLowerCase() === title.toLowerCase());
    if (dup) return { err: `an item named "${title}" is already waiting`, code: 1 };

    let nextContent;
    if (!res.exists) {
      const header = [
        "# Waiting for you",
        "",
        "One list. Newest at the top. Take a line away when it is answered, and write the answer into",
        "RULINGS.md.",
      ].join("\n");
      nextContent = header + "\n\n" + block + "\n";
    } else {
      const pre = res.preamble.replace(/\n+$/, "");
      const rest = res.blocks.map((b) => b.raw.replace(/\n+$/, "")).join("\n\n");
      const parts = [];
      if (pre) parts.push(pre);
      parts.push(block);
      if (rest) parts.push(rest);
      nextContent = parts.join("\n\n") + "\n";
    }
    const wr = atomicWrite(desk, "DECISIONS.md", nextContent);
    if (wr.err) return { err: wr.err, code: 2 };
    appendLog(desk, clock.iso, "waits", title, question);
    return { ok: true };
  });

  if (result.err) {
    console.log((result.code === 2 ? "Could not read or write DECISIONS.md: " : "Refused: ") + result.err);
    return result.code || 1;
  }
  console.log(`All well: added "${title}" to DECISIONS.md.`);
  return 0;
}

function nextArchiveFile(desk, day, title) {
  const sp = safePath(desk, "archive");
  if (sp.err) return sp;
  fs.mkdirSync(sp.full, { recursive: true });
  const slug = slugify(title);
  for (let n = 1; n <= 9999; n++) {
    const name = `decision-${day}-${String(n).padStart(4, "0")}-${slug}.md`;
    const fp = safePath(desk, "archive", name);
    if (fp.err) return fp;
    if (!fs.existsSync(fp.full)) return { rel: `archive/${name}`, full: fp.full };
  }
  return { err: "archive file limit reached" };
}

function cmdAnswered(desk, clock, titleArg) {
  const want = oneLine(titleArg);
  if (!want) {
    console.log("Missing title: use waiting.cjs answered TITLE.");
    return 1;
  }

  const result = withLock(desk, "state/waiting.lock", () => {
    const res = readDecisions(desk);
    if (res.err) return { err: res.err, code: 2 };
    if (!res.exists) return { notFound: true };

    const idx = res.blocks.findIndex((b) => b.isItem && b.title.toLowerCase() === want.toLowerCase());
    if (idx < 0) return { notFound: true };

    const target = res.blocks[idx];
    const exactText = target.itemRaw.replace(/\n+$/, "") + "\n";

    // Write verbatim archived copy using exclusive creation so nothing is overwritten.
    let archivedRel = "";
    for (let attempt = 0; attempt < 20; attempt++) {
      const cand = nextArchiveFile(desk, clock.day, target.title);
      if (cand.err) return { err: cand.err, code: 2 };
      try {
        const fd = fs.openSync(cand.full, "wx", 0o644);
        try {
          fs.writeSync(fd, exactText, 0, "utf8");
          fs.fsyncSync(fd);
        } finally {
          fs.closeSync(fd);
        }
        archivedRel = cand.rel;
        break;
      } catch (err) {
        if (err.code === "EEXIST") continue;
        return { err: err.message, code: 2 };
      }
    }
    if (!archivedRel) return { err: "could not create archive file", code: 2 };

    const parts = [];
    const pre = res.preamble.replace(/\n+$/, "");
    if (pre) parts.push(pre);
    for (let i = 0; i < res.blocks.length; i++) {
      if (i === idx) {
        const keepTrail = target.trailingRaw.replace(/\n+$/, "");
        if (keepTrail) parts.push(keepTrail);
      } else {
        parts.push(res.blocks[i].raw.replace(/\n+$/, ""));
      }
    }
    const nextContent = parts.length ? parts.join("\n\n") + "\n" : "";

    const wr = atomicWrite(desk, "DECISIONS.md", nextContent);
    if (wr.err) return { err: wr.err, code: 2 };
    appendLog(desk, clock.iso, "answered", target.title, "archived to " + archivedRel);
    return { ok: true, title: target.title, archivedRel };
  });

  if (result.notFound) {
    console.log(`Nothing there: no waiting item named "${want}".`);
    return 1;
  }
  if (result.err) {
    console.log("Could not read or write DECISIONS.md: " + result.err);
    return result.code || 2;
  }
  console.log(`All well: removed "${result.title}" and moved its text word for word to ${result.archivedRel}.`);
  console.log("Reminder: write the person's words into RULINGS.md yourself (this program does not write RULINGS.md).");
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
  if (cmd === "list") process.exit(cmdList(deskRes.desk, clock));
  if (cmd === "add") process.exit(cmdAdd(deskRes.desk, clock, opts));
  if (cmd === "answered") process.exit(cmdAnswered(deskRes.desk, clock, opts.title || pos.slice(1).join(" ")));
  console.log("Unknown command: " + cmd + ". Use --help.");
  process.exit(1);
}

main();
