// Watches letters/, orders/, DECISIONS.md, and state/gate.json and prints one line when a decision is needed.
"use strict";

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const HELP = [
  "watch.cjs: watch letters/, orders/, DECISIONS.md, and state/gate.json and print one line per decision event.",
  "Use: node watch.cjs [--desk DIR] [--every SEC] [--for SEC] | node watch.cjs [--desk DIR] --check [--max-age SEC]",
  "Writes state/watch.json on each look; --check exits 1 when that timestamp is old or missing.",
  "Refuses a second watcher on the same desk, recovers after a killed watcher, and never repeats old events.",
  "Never acts on files, never leaves the desk, never follows outside links, never starts another program, never sends anything.",
].join("\n");

const FIELD_KEYS = ["Question", "Options", "I would pick", "What waits", "Minutes", "Day", "Since"];
const ORDER_STATES = new Set(["waiting", "out", "back", "done", "stopped"]);

// A question outside the form is counted by nobody. "Nothing waits" would then be untrue, so say it.
function notCounted(text) {
  const [top, ...items] = text.replace(/\r/g, "").split(/^## /m);
  const loose = top.split("\n").filter((l) => /^\s*([-*]|\d+[.)])\s+\S/.test(l) || /\?\s*$/.test(l)).length;
  const bare = items.filter((b) => !/^Example\b/i.test(b) && !/^- (Question|Options|I would pick|What waits|Minutes|Day|Since)\b/m.test(b) && b.includes("?")).length;
  if (!loose && !bare) return "";
  return "DECISIONS.md holds " + [loose && loose + " line(s) above the first item", bare && bare + " question(s) without a line \"- Question: \""].filter(Boolean).join(" and ") +
    " that no program counts. Give each question the form of FORMS.md.";
}

function formatLocalIso(d, fixedOffset) {
  const pad = (n) => String(n).padStart(2, "0");
  if (fixedOffset) {
    const sign = fixedOffset[0] === "-" ? -1 : 1;
    const oh = Number(fixedOffset.slice(1, 3));
    const om = Number(fixedOffset.slice(4, 6));
    const shifted = new Date(d.getTime() + sign * (oh * 60 + om) * 60000);
    const day = `${shifted.getUTCFullYear()}-${pad(shifted.getUTCMonth() + 1)}-${pad(shifted.getUTCDate())}`;
    const iso = `${day}T${pad(shifted.getUTCHours())}:${pad(shifted.getUTCMinutes())}:${pad(shifted.getUTCSeconds())}${fixedOffset}`;
    return { iso, day, ms: d.getTime() };
  }
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const iso = `${day}T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
  return { iso, day, ms: d.getTime() };
}

function makeClock(nowArg) {
  if (!nowArg) return { now: () => formatLocalIso(new Date(), null) };
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})([+-]\d{2}:\d{2}|Z)$/.exec(nowArg.trim());
  const baseMs = Date.parse(nowArg.trim());
  if (!m || Number.isNaN(baseMs)) return { err: "invalid --now time: " + nowArg };
  const fixedOffset = m[3] === "Z" ? "+00:00" : m[3];
  const startedAt = Date.now();
  return {
    now: () => formatLocalIso(new Date(baseMs + (Date.now() - startedAt)), fixedOffset),
  };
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

function sleepMs(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function acquireWatchLock(desk, nowIso) {
  const sp = safePath(desk, "state", "watch.lock");
  if (sp.err) return { err: sp.err, code: 2 };
  const dir = path.dirname(sp.full);
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch (err) {
    return { err: err.message, code: 2 };
  }
  const payload = JSON.stringify({ pid: process.pid, started: nowIso }) + "\n";

  for (let attempt = 0; attempt < 8; attempt++) {
    const tmp = path.join(dir, `.watch-lock-${process.pid}-${crypto.randomBytes(4).toString("hex")}`);
    let linked = false;
    try {
      const fd = fs.openSync(tmp, "wx", 0o644);
      try {
        fs.writeSync(fd, payload, 0, "utf8");
        fs.fsyncSync(fd);
      } finally {
        fs.closeSync(fd);
      }
      try {
        fs.linkSync(tmp, sp.full);
        linked = true;
      } catch (err) {
        if (err.code === "EPERM" || err.code === "ENOTSUP" || err.code === "EXDEV") {
          const wfd = fs.openSync(sp.full, "wx", 0o644);
          try {
            fs.writeSync(wfd, payload, 0, "utf8");
            fs.fsyncSync(wfd);
          } finally {
            fs.closeSync(wfd);
          }
          linked = true;
        } else if (err.code !== "EEXIST") {
          return { err: err.message, code: 2 };
        }
      } finally {
        try { fs.unlinkSync(tmp); } catch { /* ignore */ }
      }
    } catch (err) {
      return { err: err.message, code: 2 };
    }
    if (linked) return { lockPath: sp.full };

    // Lock exists: inspect owner PID.
    let raw = "";
    let age = 0;
    try {
      raw = fs.readFileSync(sp.full, "utf8");
      age = Date.now() - fs.statSync(sp.full).mtimeMs;
    } catch {
      continue;
    }
    let ownerPid = null;
    try {
      ownerPid = JSON.parse(raw).pid;
    } catch {
      if (age < 1500) {
        sleepMs(60);
        continue;
      }
    }
    if (ownerPid && isPidAlive(ownerPid)) {
      return { busy: true, pid: ownerPid, code: 1 };
    }
    // Previous watcher was killed; remove dead lock and retry.
    try { fs.unlinkSync(sp.full); } catch { /* raced */ }
  }
  return { err: "could not claim state/watch.lock", code: 2 };
}

function releaseWatchLock(lockPath) {
  if (!lockPath) return;
  try {
    const raw = fs.readFileSync(lockPath, "utf8");
    const info = JSON.parse(raw);
    if (info.pid === process.pid) fs.unlinkSync(lockPath);
  } catch { /* ignore */ }
}

function oneLine(s) {
  return String(s == null ? "" : s).replace(/\r?\n/g, " ").trim();
}

function shortHash(s) {
  return crypto.createHash("sha256").update(String(s)).digest("hex").slice(0, 16);
}

function padId(raw) {
  const m = /^0*(\d+)$/.exec(String(raw || "").trim());
  if (!m) return null;
  return m[1].padStart(4, "0");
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
  const map = {};
  for (let i = 1; i < closeIdx; i++) {
    const line = lines[i];
    if (line === "") continue;
    const colon = line.indexOf(":");
    if (colon <= 0) return { err: "bad head line" };
    const key = line.slice(0, colon).trim();
    const rest = line.slice(colon + 1);
    if (!key || (rest.length > 0 && rest[0] !== " ")) return { err: "malformed head line" };
    map[key] = rest.length ? rest.slice(1) : "";
  }
  return { map };
}

function loadState(desk) {
  const sp = safePath(desk, "state", "watch-state.json");
  if (sp.err) return { err: sp.err };
  try {
    const raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return { err: "invalid watch-state.json" };
    return {
      seen: parsed.seen && typeof parsed.seen === "object" ? parsed.seen : {},
      knownDecisions: parsed.knownDecisions && typeof parsed.knownDecisions === "object" ? parsed.knownDecisions : null,
      lastWoke: typeof parsed.lastWoke === "string" ? parsed.lastWoke : "",
    };
  } catch (err) {
    if (err.code === "ENOENT") return { seen: {}, knownDecisions: null, lastWoke: "" };
    return { err: err.message };
  }
}

function collectAnsweredLetterIds(desk) {
  const answered = new Set();
  for (const dir of ["letters", "archive", "archive/letters"]) {
    const sp = safePath(desk, dir);
    if (sp.err || !fs.existsSync(sp.full)) continue;
    let names;
    try { names = fs.readdirSync(sp.full); } catch { continue; }
    for (const name of names) {
      if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
      const fp = safePath(desk, dir, name);
      if (fp.err) continue;
      try {
        const parsed = parseHead(fs.readFileSync(fp.full, "utf8"));
        if (parsed.err) continue;
        const ans = padId(parsed.map.answers);
        if (ans) answered.add(ans);
      } catch { /* ignore */ }
    }
  }
  return answered;
}

function scanDesk(desk, clockNow, state) {
  let readCount = 0;
  let unreadableCount = 0;
  const events = [];

  // 1. Letters
  const lDir = safePath(desk, "letters");
  if (lDir.err) {
    unreadableCount++;
    events.push({ key: `unreadable:letters/:${lDir.err}`, line: `WAKE could not read letters/: ${lDir.err}` });
  } else if (fs.existsSync(lDir.full)) {
    let names = null;
    try {
      names = fs.readdirSync(lDir.full).sort();
    } catch (err) {
      unreadableCount++;
      events.push({ key: `unreadable:letters/:${err.message}`, line: `WAKE could not read letters/: ${err.message}` });
    }
    if (names) {
      const answered = collectAnsweredLetterIds(desk);
      for (const name of names) {
        if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
        const fp = safePath(desk, "letters", name);
        if (fp.err) {
          unreadableCount++;
          events.push({ key: `unreadable:letters/${name}:${fp.err}`, line: `WAKE could not read letters/${name}: ${fp.err}` });
          continue;
        }
        let raw;
        try {
          if (!fs.statSync(fp.full).isFile()) continue;
          raw = fs.readFileSync(fp.full, "utf8");
        } catch (err) {
          unreadableCount++;
          events.push({ key: `unreadable:letters/${name}:${err.message}`, line: `WAKE could not read letters/${name}: ${err.message}` });
          continue;
        }
        const parsed = parseHead(raw);
        const id = parsed.map ? padId(parsed.map.id) : null;
        if (parsed.err || !id || !parsed.map.from || !parsed.map.to || (parsed.map.needs !== "answer" && parsed.map.needs !== "nothing")) {
          unreadableCount++;
          const why = parsed.err || "invalid letter head";
          events.push({ key: `unreadable:letters/${name}:${why}`, line: `WAKE could not read letters/${name}: ${why}` });
          continue;
        }
        readCount++;
        if (parsed.map.needs === "answer" && !answered.has(id)) {
          const about = oneLine(parsed.map.about || name);
          events.push({
            key: `letter:${id}`,
            line: `WAKE letter ${id} needs answer: ${oneLine(parsed.map.from)} -> ${oneLine(parsed.map.to)} (${about})`,
          });
        }
      }
    }
  }

  // 2. Orders
  const oDir = safePath(desk, "orders");
  if (oDir.err) {
    unreadableCount++;
    events.push({ key: `unreadable:orders/:${oDir.err}`, line: `WAKE could not read orders/: ${oDir.err}` });
  } else if (fs.existsSync(oDir.full)) {
    let names = null;
    try {
      names = fs.readdirSync(oDir.full).sort();
    } catch (err) {
      unreadableCount++;
      events.push({ key: `unreadable:orders/:${err.message}`, line: `WAKE could not read orders/: ${err.message}` });
    }
    if (names) {
      for (const name of names) {
        if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
        const fp = safePath(desk, "orders", name);
        if (fp.err) {
          unreadableCount++;
          events.push({ key: `unreadable:orders/${name}:${fp.err}`, line: `WAKE could not read orders/${name}: ${fp.err}` });
          continue;
        }
        let raw;
        try {
          if (!fs.statSync(fp.full).isFile()) continue;
          raw = fs.readFileSync(fp.full, "utf8");
        } catch (err) {
          unreadableCount++;
          events.push({ key: `unreadable:orders/${name}:${err.message}`, line: `WAKE could not read orders/${name}: ${err.message}` });
          continue;
        }
        const parsed = parseHead(raw);
        const id = parsed.map ? padId(parsed.map.id) : null;
        if (parsed.err || !id || !ORDER_STATES.has(parsed.map.state)) {
          unreadableCount++;
          const why = parsed.err || "invalid order head";
          events.push({ key: `unreadable:orders/${name}:${why}`, line: `WAKE could not read orders/${name}: ${why}` });
          continue;
        }
        readCount++;
        const title = oneLine(parsed.map.title || name);
        if (parsed.map.state === "back") {
          events.push({
            key: `order-back:${id}:${parsed.map.back || ""}`,
            line: `WAKE order ${id} came back: ${title}`,
          });
        }
        const day = (parsed.map.day || "").trim();
        if (day && validDay(day) && day <= clockNow.day && parsed.map.state !== "done" && parsed.map.state !== "stopped") {
          events.push({
            key: `order-day:${id}:${day}`,
            line: `WAKE day has come: order ${id} (${title}) due ${day}`,
          });
        }
      }
    }
  }

  // 3. DECISIONS.md
  const decPath = safePath(desk, "DECISIONS.md");
  if (decPath.err) {
    unreadableCount++;
    events.push({ key: `unreadable:DECISIONS.md:${decPath.err}`, line: `WAKE could not read DECISIONS.md: ${decPath.err}` });
  } else if (fs.existsSync(decPath.full)) {
    let raw = null;
    try {
      raw = fs.readFileSync(decPath.full, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    } catch (err) {
      unreadableCount++;
      events.push({ key: `unreadable:DECISIONS.md:${err.message}`, line: `WAKE could not read DECISIONS.md: ${err.message}` });
    }
    if (raw !== null) {
      const lines = raw.split("\n");
      let headBroken = false;
      if (lines[0] === "---") {
        let closed = false;
        for (let i = 1; i < lines.length; i++) {
          if (lines[i] === "---") { closed = true; break; }
        }
        if (!closed) headBroken = true;
      }
      if (headBroken) {
        unreadableCount++;
        events.push({ key: "unreadable:DECISIONS.md:broken head", line: "WAKE could not read DECISIONS.md: broken head" });
      } else {
        readCount++;
        const loose = notCounted(raw);
        if (loose) events.push({ key: "loose:" + shortHash(raw), line: "WAKE " + loose });
        const headingIdx = [];
        for (let i = 0; i < lines.length; i++) {
          if (/^## /.test(lines[i])) headingIdx.push(i);
        }
        const currentDecisions = {};
        for (let h = 0; h < headingIdx.length; h++) {
          const start = headingIdx[h];
          const end = h + 1 < headingIdx.length ? headingIdx[h + 1] : lines.length;
          const blockLines = lines.slice(start, end);
          const title = oneLine(blockLines[0].slice(3));
          if (/^Example\b/i.test(title)) continue;
          const fields = {};
          let answerText = "";
          let hasField = false;
          for (let i = 1; i < blockLines.length; i++) {
            const line = blockLines[i];
            for (const key of FIELD_KEYS) {
              if (line.startsWith(`- ${key}: `)) {
                hasField = true;
                fields[key] = line.slice(key.length + 4).trim();
                break;
              }
            }
            const am = /^(?:-\s*)?Answer:\s*(.+)$/i.exec(line.trim());
            if (am) answerText = am[1].trim();
          }
          if (!hasField) continue;
          const blockHash = shortHash(blockLines.join("\n").trim());
          currentDecisions[title] = blockHash;
          if (answerText) {
            events.push({
              key: `decision-answer:${title}:${shortHash(answerText)}`,
              line: `WAKE person answered "${title}": ${oneLine(answerText).slice(0, 120)}`,
            });
          } else if (state.knownDecisions && state.knownDecisions[title] && state.knownDecisions[title] !== blockHash) {
            events.push({
              key: `decision-edited:${title}:${blockHash}`,
              line: `WAKE decision "${title}" was changed in DECISIONS.md`,
            });
          }
          const day = (fields.Day || "").trim();
          if (day && validDay(day) && day <= clockNow.day) {
            events.push({
              key: `decision-day:${title}:${day}`,
              line: `WAKE day has come: decision "${title}" due ${day}`,
            });
          }
        }
        if (state.knownDecisions) {
          for (const [prevTitle, prevHash] of Object.entries(state.knownDecisions)) {
            if (!(prevTitle in currentDecisions)) {
              events.push({
                key: `decision-removed:${prevTitle}:${prevHash}`,
                line: `WAKE decision "${prevTitle}" is gone from DECISIONS.md, answered or removed`,
              });
            }
          }
        }
        state.knownDecisions = currentDecisions;
      }
    }
  }

  // 4. state/gate.json
  const gatePath = safePath(desk, "state", "gate.json");
  if (gatePath.err) {
    unreadableCount++;
    events.push({ key: `unreadable:state/gate.json:${gatePath.err}`, line: `WAKE could not read state/gate.json: ${gatePath.err}` });
  } else if (fs.existsSync(gatePath.full)) {
    let raw = null;
    try {
      raw = fs.readFileSync(gatePath.full, "utf8").replace(/^\uFEFF/, "");
    } catch (err) {
      unreadableCount++;
      events.push({ key: `unreadable:state/gate.json:${err.message}`, line: `WAKE could not read state/gate.json: ${err.message}` });
    }
    if (raw !== null) {
      try {
        const g = JSON.parse(raw);
        if (!g || !["yes", "no", "unknown"].includes(g.answer)) {
          throw new Error("invalid gate answer");
        }
        readCount++;
        if (g.answer === "no" || g.answer === "unknown") {
          const why = oneLine(g.why || "check computer or allowance");
          events.push({
            key: `gate:${g.answer}:${g.time || ""}:${why}`,
            line: `WAKE gate ${g.answer}: ${why}`,
          });
        }
      } catch (err) {
        unreadableCount++;
        events.push({ key: `unreadable:state/gate.json:${err.message}`, line: `WAKE could not read state/gate.json: ${err.message}` });
      }
    }
  }

  const newEvents = events.filter((e) => !(e.key in state.seen));
  return { readCount, unreadableCount, newEvents };
}

function cmdCheck(desk, clock, maxAgeSec) {
  const sp = safePath(desk, "state", "watch.json");
  if (sp.err) {
    console.log("Could not read state/watch.json: " + sp.err);
    return 2;
  }
  let raw;
  try {
    raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    if (err.code === "ENOENT") {
      console.log("Nothing there: no state/watch.json yet.");
      return 1;
    }
    console.log("Could not read state/watch.json: " + err.message);
    return 2;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    console.log("Could not read state/watch.json: " + err.message);
    return 2;
  }
  if (!data || typeof data.looked !== "string") {
    console.log("Could not read state/watch.json: missing looked timestamp.");
    return 2;
  }
  const lookedMs = Date.parse(data.looked);
  if (Number.isNaN(lookedMs)) {
    console.log("Could not read state/watch.json: invalid looked timestamp.");
    return 2;
  }
  const now = clock.now();
  const ageSec = Math.round((now.ms - lookedMs) / 1000);
  if (ageSec > maxAgeSec) {
    console.log(`Watcher stale: last looked ${ageSec}s ago at ${data.looked} (limit ${maxAgeSec}s).`);
    return 1;
  }
  if (typeof data.unreadable === "number" && data.unreadable > 0) {
    console.log(`Could not read: watcher saw ${data.unreadable} unreadable file(s), last looked ${ageSec}s ago at ${data.looked}.`);
    return 2;
  }
  console.log(`All well: watcher looked ${ageSec}s ago at ${data.looked} (read ${data.read || 0}, unreadable 0).`);
  return 0;
}

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") { opts.help = true; continue; }
    if (a === "--check") { opts.check = true; continue; }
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
  const clock = makeClock(opts.now);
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

  if (opts.check) {
    const maxAge = opts["max-age"] !== undefined ? Number(opts["max-age"]) : 60;
    if (!Number.isFinite(maxAge) || maxAge <= 0) {
      console.log("Invalid --max-age: use positive seconds.");
      process.exit(1);
    }
    process.exit(cmdCheck(desk, clock, maxAge));
  }

  const everySec = opts.every !== undefined ? Number(opts.every) : 5;
  const forSec = opts.for !== undefined ? Number(opts.for) : 1500;
  if (!Number.isFinite(everySec) || everySec < 0.05) {
    console.log("Invalid --every: use at least 0.05 seconds.");
    process.exit(1);
  }
  if (!Number.isFinite(forSec) || forSec < 0) {
    console.log("Invalid --for: use 0 or positive seconds.");
    process.exit(1);
  }

  const lock = acquireWatchLock(desk, clock.now().iso);
  if (lock.busy) {
    console.log(`Watch refused: another watcher (pid ${lock.pid}) is already running on this desk. If none runs, delete state/watch.lock.`);
    process.exit(1);
  }
  if (lock.err) {
    console.log("Could not read or lock state/: " + lock.err);
    process.exit(2);
  }

  const state = loadState(desk);
  if (state.err) {
    releaseWatchLock(lock.lockPath);
    console.log("Could not read state/watch-state.json: " + state.err);
    process.exit(2);
  }

  let wokeTotal = 0;
  let timer = null;
  let endTimer = null;
  let stopped = false;

  function finish(code, line) {
    if (stopped) return;
    stopped = true;
    if (timer) clearInterval(timer);
    if (endTimer) clearTimeout(endTimer);
    releaseWatchLock(lock.lockPath);
    if (line) process.stdout.write(line + "\n");
    process.exit(code);
  }

  process.on("SIGINT", () => finish(0, "Watch ended by signal."));
  process.on("SIGTERM", () => finish(0, "Watch ended by signal."));

  function tick() {
    if (stopped) return;
    const now = clock.now();
    const res = scanDesk(desk, now, state);
    if (res.newEvents.length > 0) {
      for (const e of res.newEvents) {
        state.seen[e.key] = now.iso;
      }
      state.lastWoke = now.iso;
      wokeTotal += res.newEvents.length;
    }
    const wState = atomicWrite(desk, "state/watch-state.json", JSON.stringify({
      seen: state.seen,
      knownDecisions: state.knownDecisions,
      lastWoke: state.lastWoke,
    }, null, 2) + "\n");
    if (wState.err) {
      finish(2, "Could not read or write state/watch-state.json: " + wState.err);
      return;
    }
    const wJson = atomicWrite(desk, "state/watch.json", JSON.stringify({
      looked: now.iso,
      woke: state.lastWoke || "",
      read: res.readCount,
      unreadable: res.unreadableCount,
    }, null, 2) + "\n");
    if (wJson.err) {
      finish(2, "Could not read or write state/watch.json: " + wJson.err);
      return;
    }
    for (const e of res.newEvents) {
      process.stdout.write(oneLine(e.line) + "\n");
    }
  }

  tick();
  if (forSec === 0) {
    finish(0, `Watch ended after 0s (${wokeTotal ? "all well, woke " + wokeTotal + " time(s)" : "nothing there to decide"}).`);
    return;
  }

  timer = setInterval(tick, Math.round(everySec * 1000));
  endTimer = setTimeout(() => {
    tick();
    finish(0, `Watch ended after ${forSec}s (${wokeTotal ? "all well, woke " + wokeTotal + " time(s)" : "nothing there to decide"}).`);
  }, Math.round(forSec * 1000));
}

main();
