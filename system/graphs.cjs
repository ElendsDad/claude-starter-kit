#!/usr/bin/env node
"use strict";

// Builds six Mermaid diagrams in reports/graphs/*.md and one offline
// reports/board.html from the desk files defined in FORMS.md.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const FOLDERS = [
  "orders", "done", "letters", "rulings", "waiting-for-you", "memory",
  "state", "handover", "managers", "reports", "tools", "archive",
];
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const CAPS = {
  whoPerGroup: 8, whoTotal: 24, jobDefault: 10,
  waitPerGroup: 10, weekPerDay: 6,
  contextMermaid: 18, contextSvg: 60, contextTable: 20,
};

// A question outside the form is counted by nobody. "Nothing waits" would then be untrue, so say it.
function notCounted(text) {
  const [top, ...items] = text.replace(/\r/g, "").split(/^## /m);
  const loose = top.split("\n").filter((l) => /^\s*([-*]|\d+[.)])\s+\S/.test(l) || /\?\s*$/.test(l)).length;
  const bare = items.filter((b) => !/^Example\b/i.test(b) && !/^- (Question|Options|I would pick|What waits|Minutes|Day|Since)\b/m.test(b) && b.includes("?")).length;
  if (!loose && !bare) return "";
  return "DECISIONS.md holds " + [loose && loose + " line(s) above the first item", bare && bare + " question(s) without a line \"- Question: \""].filter(Boolean).join(" and ") +
    " that no program counts. Give each question the form of FORMS.md.";
}

function printHelp() {
  process.stdout.write([
    "graphs.cjs builds six Mermaid files in reports/graphs/ and one offline reports/board.html.",
    "Usage: node graphs.cjs [--desk FOLDER] [--order ID] [--now YYYY-MM-DD] [--help]",
    "It reads only files inside the desk and writes only inside reports/graphs/ and reports/board.html.",
    "It never sends anything over a network, never runs outside scripts, and never hides unreadable files.",
    "Exits 0 when all is well or empty, 1 when unreadable files or bad input exist, 2 when it could not look.",
    "",
  ].join("\n"));
}

function normalizeOrderId(raw) {
  const s = String(raw || "").trim();
  return /^\d{1,4}$/.test(s) ? s.padStart(4, "0") : s;
}

function parseArgs(argv) {
  const opts = { desk: process.cwd(), order: null, now: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") opts.help = true;
    else if (a === "--desk") {
      if (i + 1 >= argv.length) return { error: "missing folder after --desk" };
      opts.desk = path.resolve(argv[++i]);
    } else if (a.startsWith("--desk=")) {
      const v = a.slice(7);
      if (!v) return { error: "missing folder after --desk=" };
      opts.desk = path.resolve(v);
    } else if (a === "--order") {
      if (i + 1 >= argv.length) return { error: "missing order number after --order" };
      opts.order = normalizeOrderId(argv[++i]);
    } else if (a.startsWith("--order=")) {
      const v = a.slice(8);
      if (!v) return { error: "missing order number after --order=" };
      opts.order = normalizeOrderId(v);
    } else if (a === "--now") {
      if (i + 1 >= argv.length) return { error: "missing date after --now" };
      opts.now = argv[++i];
    } else if (a.startsWith("--now=")) {
      const v = a.slice(6);
      if (!v) return { error: "missing date after --now=" };
      opts.now = v;
    } else return { error: "unknown option: " + a };
  }
  if (opts.now && !/^\d{4}-\d{2}-\d{2}(T.*)?$/.test(opts.now)) {
    return { error: "invalid --now value (expected YYYY-MM-DD or ISO timestamp)" };
  }
  return opts;
}

function formatLocalIso(date) {
  const p = (n) => String(n).padStart(2, "0");
  const off = -date.getTimezoneOffset();
  const abs = Math.abs(off);
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}:${p(date.getSeconds())}${off >= 0 ? "+" : "-"}${p(Math.floor(abs / 60))}:${p(abs % 60)}`;
}

function cleanText(raw, maxLen) {
  let s = String(raw == null ? "" : raw)
    .replace(/\r\n/g, " ")
    .replace(/[\r\n\t\u2028\u2029]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (maxLen && s.length > maxLen) s = s.slice(0, Math.max(1, maxLen - 3)).trimEnd() + "...";
  return s;
}

function escHtml(raw) {
  return String(raw == null ? "" : raw)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

const MERMAID_ESC = {
  "&": "&amp;", "#": "&#35;", "<": "&lt;", ">": "&gt;",
  '"': "&quot;", "|": "&#124;", "[": "&#91;", "]": "&#93;",
  "{": "&#123;", "}": "&#125;", "(": "&#40;", ")": "&#41;",
  "`": "&#96;", ";": "&#59;",
};

function escMermaid(raw, maxLen) {
  const s = cleanText(raw, maxLen || 52).replace(/[&#<>"|\[\]{}()`\;]/g, (ch) => MERMAID_ESC[ch]);
  return s.replace(/\b([eE])([nN][dD])\b/g, (_m, f, r) => (f === "E" ? "&#69;" : "&#101;") + r);
}

function isInsideDesk(deskReal, candidateReal) {
  const rel = path.relative(deskReal, candidateReal);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function checkSymlinkInDesk(deskReal, fullPath) {
  try {
    const raw = fs.readlinkSync(fullPath);
    if (!isInsideDesk(deskReal, path.resolve(path.dirname(fullPath), raw))) return false;
    return isInsideDesk(deskReal, fs.realpathSync(fullPath));
  } catch (_err) {
    return false;
  }
}

function safeReadUtf8(deskReal, fullPath) {
  let lst;
  try { lst = fs.lstatSync(fullPath); } catch (err) {
    return err.code === "ENOENT" ? { missing: true } : { error: err.message };
  }
  if (lst.isSymbolicLink()) {
    if (!checkSymlinkInDesk(deskReal, fullPath)) return { error: "link points outside desk" };
    try { if (!fs.statSync(fullPath).isFile()) return { error: "not a file" }; } catch (err) { return { error: err.message }; }
  } else if (!lst.isFile()) return { error: "not a file" };
  try {
    const buf = fs.readFileSync(fullPath);
    if (buf.includes(0)) return { error: "binary content" };
    return { text: buf.toString("utf8"), mtimeMs: lst.mtimeMs, size: buf.length };
  } catch (err) { return { error: err.message }; }
}

function parseHeadFile(text) {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/);
  if (lines[0] !== "---") return null;
  const endIdx = lines.indexOf("---", 1);
  if (endIdx < 0) return null;
  const head = {};
  for (let i = 1; i < endIdx; i++) {
    const line = lines[i];
    if (!line.trim()) continue;
    const colon = line.indexOf(":");
    if (colon <= 0) return null;
    const rest = line.slice(colon + 1);
    head[line.slice(0, colon).trim()] = rest.startsWith(" ") ? rest.slice(1) : rest;
  }
  return { head, body: lines.slice(endIdx + 1).join("\n") };
}

function parseRulingsText(text, relFile) {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/);
  const rows = [];
  for (const line of lines) {
    let trimmed = line.trim();
    if (!trimmed.startsWith("|")) continue;
    trimmed = trimmed.endsWith("|") && !trimmed.endsWith("\\|") ? trimmed.slice(1, -1) : trimmed.slice(1);
    const cells = [];
    let cur = "";
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === "\\" && trimmed[i + 1] === "|") { cur += "|"; i++; }
      else if (trimmed[i] === "|") { cells.push(cur.trim()); cur = ""; }
      else cur += trimmed[i];
    }
    cells.push(cur.trim());
    if (cells.length < 3 || !cells[0] || /^[-:\s]+$/.test(cells[0])) continue;
    if (cells[0].toLowerCase() === "time" || /^example\b/i.test(cells[0])) continue;
    rows.push({
      time: cells[0],
      words: cells[1].replace(/<br\s*\/?>/gi, " "),
      reading: cells[2].replace(/<br\s*\/?>/gi, " "),
      file: relFile,
    });
  }
  return rows;
}

function parseDecisionsText(text) {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/);
  const items = [];
  let cur = null;
  const keyMap = {
    question: "question", options: "options", "i would pick": "pick",
    "what waits": "waits", minutes: "minutes", day: "day", since: "since",
  };
  for (const line of lines) {
    const h = /^##\s+(.+)$/.exec(line);
    if (h) {
      if (cur && !/^example\b/i.test(cur.title)) items.push(cur);
      cur = { title: h[1].trim(), question: "", options: "", pick: "", waits: "", minutes: "", day: "", since: "" };
      continue;
    }
    if (!cur) continue;
    const m = /^-\s+([^:]+):\s*(.*)$/.exec(line);
    if (m && keyMap[m[1].trim().toLowerCase()]) cur[keyMap[m[1].trim().toLowerCase()]] = m[2].trim();
  }
  if (cur && !/^example\b/i.test(cur.title)) items.push(cur);
  return items;
}

function extractDay(val) {
  const m = /(\d{4}-\d{2}-\d{2})/.exec(String(val || ""));
  return m ? m[1] : "";
}
function parseDayUtc(dayStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dayStr || "");
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}
function formatDayUtc(ms) {
  const d = new Date(ms);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
}
function mondayOfWeek(dayStr) {
  const ms = parseDayUtc(dayStr);
  if (ms == null) return null;
  return ms - ((new Date(ms).getUTCDay() + 6) % 7) * 86400000;
}

// ======================== DESK READER ========================

function readDesk(deskReal) {
  const data = {
    orders: [], managers: [], decisions: [], rulings: [], rulingsMap: new Map(),
    letters: [], handovers: [], contextPoints: [], folderStats: [], unreadable: [],
    unreadableByArea: { orders: 0, done: 0, managers: 0, decisions: 0, rulings: 0, letters: 0, handover: 0, context: 0, folders: 0 },
    hasAnyData: false,
  };
  const addUnr = (area, relPath, reason) => {
    data.unreadable.push({ area, path: relPath, reason });
    if (area in data.unreadableByArea) data.unreadableByArea[area]++;
  };

  function listSafeDir(folderName) {
    const dirPath = path.join(deskReal, folderName);
    let lst;
    try { lst = fs.lstatSync(dirPath); } catch (err) {
      if (err.code === "ENOENT") return { status: "missing", entries: [] };
      addUnr("folders", folderName + "/", err.message);
      return { status: "unreadable", entries: [] };
    }
    if (lst.isSymbolicLink()) {
      if (!checkSymlinkInDesk(deskReal, dirPath)) { addUnr("folders", folderName + "/", "link points outside desk"); return { status: "unreadable", entries: [] }; }
      try { if (!fs.statSync(dirPath).isDirectory()) { addUnr("folders", folderName + "/", "not a folder"); return { status: "unreadable", entries: [] }; } }
      catch (err) { addUnr("folders", folderName + "/", err.message); return { status: "unreadable", entries: [] }; }
    } else if (!lst.isDirectory()) { addUnr("folders", folderName + "/", "not a folder"); return { status: "unreadable", entries: [] }; }
    try {
      const entries = fs.readdirSync(dirPath, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
      return { status: "ok", entries, dirPath };
    } catch (err) {
      addUnr("folders", folderName + "/", err.message);
      return { status: "unreadable", entries: [] };
    }
  }

  function readHeadDir(folderName, area, onRecord) {
    const listed = listSafeDir(folderName);
    let count = 0;
    let unr = listed.status === "unreadable" ? 1 : 0;
    let oldestOpen = null;
    const trackOldest = (label, stamp) => {
      if (!oldestOpen || stamp.localeCompare(oldestOpen.stamp) < 0) oldestOpen = { label, stamp };
    };
    if (listed.status === "ok") {
      for (const entry of listed.entries) {
        if (entry.name === "README.md" || entry.name.startsWith(".")) continue;
        const rel = folderName + "/" + entry.name;
        count++;
        data.hasAnyData = true;
        const rd = safeReadUtf8(deskReal, path.join(listed.dirPath, entry.name));
        if (rd.error || rd.missing) { addUnr(area, rel, rd.error || "missing"); unr++; continue; }
        const parsed = parseHeadFile(rd.text);
        if (!parsed) { addUnr(area, rel, "missing or invalid head"); unr++; continue; }
        onRecord(parsed.head, entry.name, rel, rd.mtimeMs, trackOldest);
      }
    }
    return { name: folderName, status: listed.status, count, unreadable: unr, oldestOpen };
  }

  const folderMap = new Map();
  for (const folderName of ["orders", "done"]) {
    folderMap.set(folderName, readHeadDir(folderName, folderName, (h, name, rel, mtimeMs, trackOldest) => {
      const fn = /^(\d{4})/.exec(name);
      const id = normalizeOrderId(h.id || (fn ? fn[1] : name));
      const state = (h.state || "").trim() || (folderName === "done" ? "done" : "waiting");
      const order = {
        id, file: rel, folder: folderName, title: h.title || name,
        forWhom: (h.for || "").trim(), by: (h.by || "").trim(), state,
        after: (h.after || "").split(",").map((s) => s.trim()).filter(Boolean).map(normalizeOrderId),
        created: (h.created || "").trim(), out: (h.out || "").trim(),
        back: (h.back || "").trim(), looked: (h.looked || "").trim(),
        packageName: (h.package || "").trim(), day: (h.day || "").trim(),
        word: (h.word || "").trim(), proof: (h.proof || "").trim(), mtimeMs,
      };
      data.orders.push(order);
      if (folderName === "orders" && state !== "done" && state !== "stopped") {
        trackOldest(order.id, order.created || order.day || formatDayUtc(mtimeMs));
      }
    }));
  }

  folderMap.set("managers", readHeadDir("managers", "managers", (h, name, rel, mtimeMs, trackOldest) => {
    const stem = name.replace(/\.md$/i, "");
    const mgr = {
      file: rel, filename: name, stem, name: (h.name || stem).trim(),
      field: (h.field || "").trim(), to: (h.to || "").trim(),
      state: (h.state || "active").trim(), since: (h.since || "").trim(), ended: (h.ended || "").trim(),
    };
    data.managers.push(mgr);
    if (mgr.state === "active") trackOldest(mgr.name, mgr.since || formatDayUtc(mtimeMs));
  }));

  {
    const stat = readHeadDir("letters", "letters", (h, name, rel, mtimeMs) => {
      const fn = /^(\d{4})/.exec(name);
      data.letters.push({
        id: normalizeOrderId(h.id || (fn ? fn[1] : name)), file: rel,
        time: (h.time || "").trim() || formatDayUtc(mtimeMs),
        needs: (h.needs || "").trim(), read: (h.read || "").trim(),
        answers: normalizeOrderId(h.answers || ""),
      });
    });
    const answered = new Set(data.letters.map((l) => l.answers).filter(Boolean));
    for (const l of data.letters) {
      if (!l.read || (l.needs === "answer" && !answered.has(l.id))) {
        if (!stat.oldestOpen || l.time.localeCompare(stat.oldestOpen.stamp) < 0) stat.oldestOpen = { label: l.id, stamp: l.time };
      }
    }
    folderMap.set("letters", stat);
  }

  folderMap.set("handover", readHeadDir("handover", "handover", (h, name, _rel, mtimeMs, trackOldest) => {
    const fn = /^(\d{4})/.exec(name);
    const card = {
      id: normalizeOrderId(h.id || (fn ? fn[1] : name)),
      state: (h.state || "waiting").trim(),
      time: (h.time || "").trim() || formatDayUtc(mtimeMs),
    };
    data.handovers.push(card);
    if (card.state !== "taken") trackOldest(card.id, card.time);
  }));

  // RULINGS.md and rulings/
  {
    const rr = safeReadUtf8(deskReal, path.join(deskReal, "RULINGS.md"));
    if (rr.error) addUnr("rulings", "RULINGS.md", rr.error);
    else if (!rr.missing) {
      const parsed = parseRulingsText(rr.text, "RULINGS.md");
      if (parsed.length > 0) data.hasAnyData = true;
      for (const r of parsed) { data.rulings.push(r); if (!data.rulingsMap.has(r.time)) data.rulingsMap.set(r.time, r); }
    }
    const listed = listSafeDir("rulings");
    let count = 0;
    let unr = listed.status === "unreadable" ? 1 : 0;
    if (listed.status === "ok") {
      for (const entry of listed.entries) {
        if (entry.name === "README.md" || entry.name.startsWith(".")) continue;
        count++; data.hasAnyData = true;
        const rd = safeReadUtf8(deskReal, path.join(listed.dirPath, entry.name));
        if (rd.error || rd.missing) { addUnr("rulings", "rulings/" + entry.name, rd.error || "missing"); unr++; continue; }
        for (const r of parseRulingsText(rd.text, "rulings/" + entry.name)) {
          data.rulings.push(r); if (!data.rulingsMap.has(r.time)) data.rulingsMap.set(r.time, r);
        }
      }
    }
    folderMap.set("rulings", { name: "rulings", status: listed.status, count, unreadable: unr, oldestOpen: null });
  }

  // DECISIONS.md
  {
    const rd = safeReadUtf8(deskReal, path.join(deskReal, "DECISIONS.md"));
    if (rd.error) addUnr("decisions", "DECISIONS.md", rd.error);
    else if (!rd.missing) {
      data.decisions = parseDecisionsText(rd.text);
      const loose = notCounted(rd.text);
      if (loose) addUnr("decisions", "DECISIONS.md", loose);
      if (data.decisions.length > 0) data.hasAnyData = true;
    }
  }

  // state/ and state/context.jsonl
  {
    const listed = listSafeDir("state");
    let count = 0;
    let unr = listed.status === "unreadable" ? 1 : 0;
    if (listed.status === "ok") {
      for (const entry of listed.entries) {
        if (entry.name === "README.md" || entry.name.startsWith(".")) continue;
        const full = path.join(listed.dirPath, entry.name);
        let st;
        try { st = fs.lstatSync(full); } catch (err) { addUnr("folders", "state/" + entry.name, err.message); unr++; continue; }
        if (entry.name === "LOG.md" && st.isFile() && st.size === 0) continue;
        count++; data.hasAnyData = true;
      }
      const rd = safeReadUtf8(deskReal, path.join(listed.dirPath, "context.jsonl"));
      if (rd.error) { addUnr("context", "state/context.jsonl", rd.error); unr++; }
      else if (!rd.missing) {
        const parseMetric = (v) => (v === null || v === undefined ? { ok: true, value: null } : typeof v === "number" && Number.isFinite(v) ? { ok: true, value: v } : { ok: false, value: null });
        rd.text.split(/\r?\n/).forEach((raw, i) => {
          const line = raw.trim();
          if (!line) return;
          let obj;
          try { obj = JSON.parse(line); } catch (_e) { addUnr("context", "state/context.jsonl:" + (i + 1), "invalid JSON"); unr++; return; }
          if (!obj || typeof obj !== "object" || Array.isArray(obj) || typeof obj.time !== "string" || !obj.time.trim()) {
            addUnr("context", "state/context.jsonl:" + (i + 1), "invalid record"); unr++; return;
          }
          const p = parseMetric(obj.percent);
          const f = parseMetric(obj.fiveHour);
          const w = parseMetric(obj.week);
          if (!p.ok || !f.ok || !w.ok) { addUnr("context", "state/context.jsonl:" + (i + 1), "non-numeric metric"); unr++; return; }
          data.hasAnyData = true;
          data.contextPoints.push({
            index: i, time: obj.time.trim(),
            session: typeof obj.session === "string" ? obj.session.trim() : "",
            percent: p.value, fiveHour: f.value, week: w.value,
          });
        });
        data.contextPoints.sort((a, b) => a.time.localeCompare(b.time) || a.index - b.index);
      }
    }
    folderMap.set("state", { name: "state", status: listed.status, count, unreadable: unr, oldestOpen: null });
  }

  // Remaining folders
  for (const folderName of ["waiting-for-you", "memory", "reports", "tools", "archive"]) {
    const listed = listSafeDir(folderName);
    let count = 0;
    let unr = listed.status === "unreadable" ? 1 : 0;
    let oldestOpen = null;
    if (listed.status === "ok") {
      for (const entry of listed.entries) {
        if (entry.name === "README.md" || entry.name.startsWith(".")) continue;
        if (folderName === "reports" && (entry.name === "board.html" || entry.name === "graphs")) continue;
        const full = path.join(listed.dirPath, entry.name);
        let st;
        try { st = fs.lstatSync(full); } catch (err) { addUnr("folders", folderName + "/" + entry.name, err.message); unr++; continue; }
        if (st.isSymbolicLink() && !checkSymlinkInDesk(deskReal, full)) { addUnr("folders", folderName + "/" + entry.name, "link points outside desk"); unr++; continue; }
        if (folderName === "memory" && entry.name === "INDEX.md" && st.isFile() && st.size === 0) continue;
        count++; data.hasAnyData = true;
        if (folderName === "waiting-for-you") {
          const decMatch = data.decisions.find(
            (d) => d.since && ((d.waits || "").includes(entry.name) || (d.title || "").includes(entry.name) || (d.options || "").includes(entry.name))
          );
          const stamp = decMatch ? decMatch.since : formatDayUtc(st.mtimeMs);
          if (!oldestOpen || stamp.localeCompare(oldestOpen.stamp) < 0) oldestOpen = { label: entry.name, stamp };
        }
      }
    }
    folderMap.set(folderName, { name: folderName, status: listed.status, count, unreadable: unr, oldestOpen });
  }

  data.folderStats = FOLDERS.map((name) => folderMap.get(name));
  return data;
}

// ======================== MODEL BUILDER ========================

function chooseReferenceDay(data, optsNow, realNow) {
  if (optsNow) return { refDay: optsNow.slice(0, 10), source: "option --now" };
  const realDay = formatLocalIso(realNow).slice(0, 10);
  const realMs = parseDayUtc(realDay);
  const orderDays = data.orders.map((o) => extractDay(o.day)).filter(Boolean);
  if (orderDays.length === 0 || orderDays.some((d) => Math.abs(parseDayUtc(d) - realMs) <= 30 * 86400000)) {
    return { refDay: realDay, source: "local clock" };
  }
  const stamps = [];
  for (const pt of data.contextPoints) { const d = extractDay(pt.time); if (d) stamps.push(d); }
  for (const o of data.orders) for (const f of [o.created, o.out, o.back, o.looked]) { const d = extractDay(f); if (d) stamps.push(d); }
  for (const r of data.rulings) { const d = extractDay(r.time); if (d) stamps.push(d); }
  for (const dec of data.decisions) { const d = extractDay(dec.since); if (d) stamps.push(d); }
  if (stamps.length > 0) { stamps.sort(); return { refDay: stamps[stamps.length - 1], source: "latest desk timestamp" }; }
  orderDays.sort();
  return { refDay: orderDays[0], source: "desk order day" };
}

function buildModel(data, opts, builtAt, refInfo) {
  const refDay = refInfo.refDay;
  const orderById = new Map();
  for (const o of data.orders) if (!orderById.has(o.id) || o.folder === "orders") orderById.set(o.id, o);

  const mgrLookup = new Map();
  for (const m of data.managers) {
    mgrLookup.set(m.name.toLowerCase(), m);
    mgrLookup.set(m.stem.toLowerCase(), m);
    mgrLookup.set(m.filename.toLowerCase(), m);
  }

  const openOrders = data.orders.filter((o) => o.state !== "done" && o.state !== "stopped");
  const sortNewest = (a, b) => (b.created || "").localeCompare(a.created || "") || b.id.localeCompare(a.id);
  const sortPriority = (a, b) => (a.day && a.day < refDay ? 0 : 1) - (b.day && b.day < refDay ? 0 : 1) || sortNewest(a, b);

  // a. Who does what
  const mgrGroups = data.managers.map((m) => ({ key: "mgr:" + m.stem, kind: "manager", name: m.name, field: m.field, state: m.state, orders: [] }));
  const mgrToGroup = new Map(mgrGroups.map((g, i) => [data.managers[i], g]));
  const helperG = { key: "helper", kind: "helper", name: "Helpers", field: "one-off orders", state: "active", orders: [] };
  const readerG = { key: "reader", kind: "reader", name: "Readers", field: "independent checks", state: "active", orders: [] };
  const otherG = { key: "other", kind: "other", name: "Other", field: "other targets", state: "active", orders: [] };
  for (const o of openOrders) {
    const f = o.forWhom.toLowerCase();
    if (!f || f === "helper") helperG.orders.push(o);
    else if (f === "reader") readerG.orders.push(o);
    else if (mgrLookup.has(f)) mgrToGroup.get(mgrLookup.get(f)).orders.push(o);
    else otherG.orders.push(o);
  }
  const roleGroups = [...mgrGroups, helperG, readerG, ...(otherG.orders.length ? [otherG] : [])];
  let shownWho = 0;
  for (const g of roleGroups) {
    g.orders.sort(sortPriority);
    g.totalOpen = g.orders.length;
    g.shownOrders = g.orders.slice(0, Math.min(CAPS.whoPerGroup, Math.max(0, CAPS.whoTotal - shownWho)));
    g.hiddenOrders = g.orders.length - g.shownOrders.length;
    shownWho += g.shownOrders.length;
  }
  const whoUnr = data.unreadableByArea.orders + data.unreadableByArea.managers + data.unreadableByArea.decisions;

  // b. Way of one job
  const sortedAll = [...data.orders].sort(sortNewest);
  const jobUnr = data.unreadableByArea.orders + data.unreadableByArea.done + data.unreadableByArea.rulings;
  const matched = opts.order ? data.orders.filter((o) => o.id === opts.order) : sortedAll.slice(0, CAPS.jobDefault);
  const jobRows = matched.map((o) => {
    const ruling = o.word ? data.rulingsMap.get(o.word) : null;
    const stopped = o.state === "stopped";
    const done = o.state === "done";
    const outOk = Boolean(o.out || o.state === "out" || o.back || done);
    const backOk = Boolean(o.back || o.state === "back" || done);
    const lookOk = Boolean(o.looked || done);
    const st = (ok) => (ok ? "done" : stopped ? "stopped" : "pending");
    return {
      order: o,
      stages: [
        { label: "word", status: o.word ? (ruling ? "done" : "warn") : "pending", detail: o.word ? (ruling ? `${o.word}: ${ruling.words}` : `${o.word} (not in RULINGS.md)`) : "none recorded" },
        { label: "order", status: "done", detail: `${o.created || "no timestamp"} for ${o.forWhom || "helper"}` },
        { label: "out", status: st(outOk), detail: o.out || (outOk ? "out" : "not yet out") },
        { label: "back", status: st(backOk), detail: o.back || (backOk ? "back" : "not yet back") },
        { label: "looked", status: lookOk ? (o.looked ? "done" : "warn") : st(false), detail: o.looked || (done ? "missing looked time" : "not yet looked") },
        { label: "done", status: done ? (o.proof && o.looked ? "done" : "warn") : st(false), detail: done ? (o.proof || "missing proof") : stopped ? "stopped" : `open (${o.state})` },
      ],
    };
  });

  // c. Folders
  const foldersUnr = data.folderStats.reduce((s, f) => s + f.unreadable, 0);
  const foldersFiles = data.folderStats.reduce((s, f) => s + f.count, 0);

  // d. Waiting
  const waitPerson = data.decisions.map((d) => ({
    title: d.title, waits: d.waits,
    meta: [d.since && "since " + d.since, d.day && "due " + d.day, d.minutes && d.minutes + "m"].filter(Boolean).join(", "),
  }));
  const waitOrder = [];
  const waitHelper = [];
  const waitReader = [];
  const waitLook = [];
  for (const o of openOrders) {
    const late = Boolean(o.day && o.day < refDay);
    const blockers = o.after.filter((id) => { const t = orderById.get(id); return !t || t.state !== "done"; });
    if (blockers.length) waitOrder.push({ id: o.id, title: o.title, blockers, day: o.day, late, state: o.state });
    else if (o.state === "back") waitLook.push({ id: o.id, title: o.title, forWhom: o.forWhom || "helper", day: o.day, late, state: o.state });
    else if (o.forWhom.toLowerCase() === "reader") waitReader.push({ id: o.id, title: o.title, forWhom: "reader", day: o.day, late, state: o.state });
    else waitHelper.push({ id: o.id, title: o.title, forWhom: o.forWhom || "helper", day: o.day, late, state: o.state });
  }
  const sortWait = (a, b) => (a.late ? 0 : 1) - (b.late ? 0 : 1) || (a.day || "9999").localeCompare(b.day || "9999") || a.id.localeCompare(b.id);
  [waitOrder, waitHelper, waitReader, waitLook].forEach((arr) => arr.sort(sortWait));
  const mkWaitGroup = (key, label, symbol, arr) => ({
    key, label, symbol, total: arr.length, items: arr.slice(0, CAPS.waitPerGroup), hidden: Math.max(0, arr.length - CAPS.waitPerGroup),
  });
  const waitGroups = [
    mkWaitGroup("person", "For the person (DECISIONS.md)", "P", waitPerson),
    mkWaitGroup("helper", "For a helper or manager", "H", waitHelper),
    mkWaitGroup("reader", "For a reader", "R", waitReader),
    mkWaitGroup("order", "For another order", "A", waitOrder),
    ...(waitLook.length ? [mkWaitGroup("orchestrator", "Back for orchestrator to look", "O", waitLook)] : []),
  ];
  const waitUnr = data.unreadableByArea.decisions + data.unreadableByArea.orders;
  const waitTotal = waitPerson.length + waitHelper.length + waitReader.length + waitOrder.length + waitLook.length;

  // e. Week with packages
  const monMs = mondayOfWeek(refDay);
  const weekDays = WEEKDAYS.map((weekday, i) => {
    const day = formatDayUtc(monMs + i * 86400000);
    return { day, weekday, isRef: day === refDay, orders: [], done: 0, late: 0, due: 0, stopped: 0 };
  });
  const slotMap = new Map(weekDays.map((d) => [d.day, d]));
  const earlierLate = { day: "Earlier", weekday: "Late", isRef: false, orders: [], done: 0, late: 0, due: 0, stopped: 0 };
  let laterCount = 0; let undatedCount = 0; let earlierClosedCount = 0; let totalLate = 0;

  for (const o of data.orders) {
    const d = extractDay(o.day);
    if (!d) { undatedCount++; continue; }
    const status = o.state === "done" ? "done" : o.state === "stopped" ? "stopped" : d < refDay ? "late" : "due";
    if (status === "late") totalLate++;
    const item = { id: o.id, title: o.title, pkg: o.packageName || "(no package)", day: d, state: o.state, status };
    if (slotMap.has(d)) { const sl = slotMap.get(d); sl.orders.push(item); sl[status]++; }
    else if (d < weekDays[0].day) { if (status === "late") { earlierLate.orders.push(item); earlierLate.late++; } else earlierClosedCount++; }
    else if (d > weekDays[6].day) laterCount++;
  }
  const sOrd = { late: 0, due: 1, done: 2, stopped: 3 };
  const weekSlots = earlierLate.orders.length ? [earlierLate, ...weekDays] : weekDays;
  let hiddenInWeek = 0;
  for (const sl of weekSlots) {
    sl.orders.sort((a, b) => sOrd[a.status] - sOrd[b.status] || a.pkg.localeCompare(b.pkg) || a.id.localeCompare(b.id));
    sl.shown = sl.orders.slice(0, CAPS.weekPerDay);
    sl.hidden = Math.max(0, sl.orders.length - sl.shown.length);
    hiddenInWeek += sl.hidden;
    const pm = new Map();
    for (const it of sl.orders) {
      if (!pm.has(it.pkg)) pm.set(it.pkg, { name: it.pkg, done: 0, late: 0, due: 0, stopped: 0 });
      pm.get(it.pkg)[it.status]++;
    }
    sl.packages = [...pm.values()];
  }
  const weekUnr = data.unreadableByArea.orders + data.unreadableByArea.done;

  // f. Context
  const pts = data.contextPoints;
  const ctxUnr = data.unreadableByArea.context;

  return {
    builtAt, refDay, refSource: refInfo.source,
    totalUnreadable: data.unreadable.length, unreadableList: data.unreadable,
    a: {
      decisionsCount: data.decisions.length, groups: roleGroups, totalOpen: openOrders.length,
      unreadable: whoUnr, empty: data.managers.length === 0 && openOrders.length === 0 && data.decisions.length === 0 && whoUnr === 0,
    },
    b: {
      requestedOrder: opts.order, missingRequested: Boolean(opts.order && matched.length === 0),
      rows: jobRows, totalOrders: sortedAll.length,
      hiddenOrders: opts.order ? 0 : Math.max(0, sortedAll.length - matched.length),
      unreadable: jobUnr, empty: !opts.order && sortedAll.length === 0 && jobUnr === 0,
    },
    c: { folders: data.folderStats, totalFiles: foldersFiles, unreadable: foldersUnr },
    d: { groups: waitGroups, total: waitTotal, unreadable: waitUnr, empty: waitTotal === 0 && waitUnr === 0 },
    e: {
      refDay, refSource: refInfo.source, weekStart: weekDays[0].day, weekEnd: weekDays[6].day,
      slots: weekSlots, totalLate, laterCount, undatedCount, earlierClosedCount, hiddenInWeek, unreadable: weekUnr,
      empty: weekSlots.every((s) => s.orders.length === 0) && laterCount === 0 && undatedCount === 0 && weekUnr === 0,
    },
    f: {
      totalPoints: pts.length,
      mermaidPoints: pts.slice(-CAPS.contextMermaid), mermaidHidden: Math.max(0, pts.length - CAPS.contextMermaid),
      svgPoints: pts.slice(-CAPS.contextSvg), svgHidden: Math.max(0, pts.length - CAPS.contextSvg),
      tablePoints: pts.slice(-CAPS.contextTable), tableHidden: Math.max(0, pts.length - CAPS.contextTable),
      unreadable: ctxUnr, empty: pts.length === 0 && ctxUnr === 0,
    },
  };
}

// ======================== MERMAID GENERATORS ========================

const wrapMermaid = (builtAt, src, lines) => `Built ${builtAt} from ${src}.\n\n\`\`\`mermaid\n${lines.join("\n")}\n\`\`\`\n`;

function mermaidWhoDoesWhat(m) {
  const lines = ["flowchart TD"];
  if (m.a.empty) {
    lines.push('  person["Person"]', '  orch["Orchestrator"]', '  empty["Nothing there: no managers, open orders or decisions"]', "  person --> orch", "  orch -.-> empty");
    return wrapMermaid(m.builtAt, "managers/, orders/, done/, DECISIONS.md", lines);
  }
  lines.push(`  person["Person<br/>${m.a.decisionsCount} waiting in DECISIONS.md"]`);
  lines.push(`  orch["Orchestrator<br/>${m.a.totalOpen} open order(s)"]`, "  person --> orch");
  let idx = 0;
  for (const g of m.a.groups) {
    if (g.kind !== "manager" && g.totalOpen === 0) continue;
    const gid = "role_" + idx++;
    const tag = g.kind === "manager" ? "Manager: " : "";
    const st = g.kind === "manager" && g.state !== "active" ? " [" + escMermaid(g.state, 20) + "]" : "";
    const fld = g.field ? "<br/>" + escMermaid(g.field, 36) : "";
    lines.push(`  ${gid}["${tag}${escMermaid(g.name, 36)}${st}${fld}<br/>${g.totalOpen} open"]`, `  orch --> ${gid}`);
    for (const o of g.shownOrders) {
      const oid = "ord_" + idx++;
      const late = o.day && o.day < m.refDay ? " [LATE]" : "";
      lines.push(`  ${oid}["${escMermaid(o.id, 16)} ${escMermaid(o.title, 36)}<br/>[${escMermaid(o.state, 16)}]${late}"]`, `  ${gid} --> ${oid}`);
    }
    if (g.hiddenOrders > 0) {
      const mid = "more_" + idx++;
      lines.push(`  ${mid}["${g.hiddenOrders} more open order(s) not shown"]`, `  ${gid} -.-> ${mid}`);
    }
  }
  if (m.a.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.a.unreadable} file(s) could not be read"]`, "  orch -.-> unr");
  return wrapMermaid(m.builtAt, "managers/, orders/, done/, DECISIONS.md", lines);
}

function mermaidJobPath(m) {
  const lines = ["flowchart LR"];
  if (m.b.missingRequested) {
    lines.push(`  miss["Order ${escMermaid(m.b.requestedOrder, 20)} not found in orders/ or done/"]`);
    if (m.b.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.b.unreadable} file(s) could not be read"]`);
    return wrapMermaid(m.builtAt, "orders/, done/, RULINGS.md, rulings/", lines);
  }
  if (m.b.empty) {
    lines.push('  empty["Nothing there: no orders in orders/ or done/"]');
    return wrapMermaid(m.builtAt, "orders/, done/, RULINGS.md, rulings/", lines);
  }
  const sym = { done: "[ok]", warn: "[check]", stopped: "[stopped]", pending: "[open]" };
  m.b.rows.forEach((row, r) => {
    lines.push(`  subgraph job_${r} ["${escMermaid(row.order.id + " " + row.order.title, 48)}"]`);
    row.stages.forEach((st, s) => {
      lines.push(`    j${r}_s${s}["${st.label} ${sym[st.status]}<br/>${escMermaid(st.detail, 40)}"]`);
      if (s > 0) lines.push(`    j${r}_s${s - 1} ${st.status === "pending" ? "-.->" : "-->"} j${r}_s${s}`);
    });
    lines.push("  end");
  });
  if (m.b.hiddenOrders > 0) lines.push(`  more["Showing last ${m.b.rows.length} of ${m.b.totalOrders} orders (${m.b.hiddenOrders} not shown)"]`);
  if (m.b.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.b.unreadable} file(s) could not be read"]`);
  return wrapMermaid(m.builtAt, "orders/, done/, RULINGS.md, rulings/", lines);
}

function mermaidFolders(m) {
  const lines = ["flowchart LR", `  desk["Desk folders<br/>${m.c.totalFiles} file(s) counted"]`];
  m.c.folders.forEach((f, i) => {
    let body = escMermaid(f.name + "/", 24);
    body += f.status === "unreadable" ? "<br/>UNREADABLE" : f.status === "missing" ? "<br/>missing folder" : f.count === 0 ? "<br/>0 files (empty)" : `<br/>${f.count} file(s)`;
    if (f.oldestOpen) body += `<br/>oldest open: ${escMermaid(f.oldestOpen.label, 20)} (${escMermaid(extractDay(f.oldestOpen.stamp) || f.oldestOpen.stamp, 16)})`;
    if (f.unreadable > 0 && f.status !== "unreadable") body += `<br/>UNREADABLE: ${f.unreadable}`;
    lines.push(`  f_${i}["${body}"]`, `  desk ${f.status === "unreadable" || f.unreadable > 0 ? "-.->" : "-->"} f_${i}`);
  });
  return wrapMermaid(m.builtAt, "the twelve desk folders (excluding README.md and generated graphs)", lines);
}

function mermaidWaiting(m) {
  const lines = ["flowchart LR"];
  if (m.d.empty) {
    lines.push('  empty["Nothing there: nothing is waiting"]');
    return wrapMermaid(m.builtAt, "DECISIONS.md, orders/, done/", lines);
  }
  let idx = 0;
  for (const g of m.d.groups) {
    const gid = "wait_" + g.key;
    lines.push(`  ${gid}["${escMermaid(g.label, 42)}<br/>${g.total} item(s)"]`);
    if (g.total === 0) {
      const nid = "none_" + idx++;
      lines.push(`  ${nid}["Nothing waiting"]`, `  ${nid} -.-> ${gid}`);
      continue;
    }
    for (const item of g.items) {
      const nid = "w_" + idx++;
      const lbl = g.key === "person"
        ? escMermaid(item.title, 40) + (item.meta ? "<br/>" + escMermaid(item.meta, 36) : "")
        : g.key === "order"
          ? `${escMermaid(item.id + " " + item.title, 38)}<br/>waits on ${escMermaid(item.blockers.join(", "), 28)}${item.late ? " [LATE]" : ""}`
          : `${escMermaid(item.id + " " + item.title, 38)}<br/>${escMermaid(item.forWhom + " [" + item.state + "]", 30)}${item.late ? " [LATE]" : ""}`;
      lines.push(`  ${nid}["${lbl}"]`, `  ${nid} --> ${gid}`);
    }
    if (g.hidden > 0) {
      const hid = "wh_" + idx++;
      lines.push(`  ${hid}["${g.hidden} more not shown"]`, `  ${hid} -.-> ${gid}`);
    }
  }
  if (m.d.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.d.unreadable} file(s) could not be read"]`);
  return wrapMermaid(m.builtAt, "DECISIONS.md, orders/, done/", lines);
}

function mermaidWeek(m) {
  const lines = [
    "flowchart TD",
    `  hdr["Week ${m.e.weekStart} to ${m.e.weekEnd}<br/>Reference day: ${m.e.refDay} (${escMermaid(m.e.refSource, 28)})"]`,
  ];
  if (m.e.empty) {
    lines.push('  empty["Nothing there: no dated orders"]', "  hdr -.-> empty");
    return wrapMermaid(m.builtAt, "orders/, done/", lines);
  }
  let idx = 0;
  m.e.slots.forEach((slot, i) => {
    const title = slot.day === "Earlier" ? "Earlier (late)" : `${slot.weekday} ${slot.day}${slot.isRef ? " (today)" : ""}`;
    lines.push(`  subgraph day_${i} ["${escMermaid(title, 36)}"]`);
    if (slot.orders.length === 0) lines.push(`    dempty_${idx++}["No orders due"]`);
    else {
      for (const it of slot.shown) {
        lines.push(`    wo_${idx++}["[${it.status.toUpperCase()}] ${escMermaid(it.id + " " + it.title, 34)}<br/>pkg: ${escMermaid(it.pkg, 28)}"]`);
      }
      if (slot.hidden > 0) lines.push(`    wmore_${idx++}["${slot.hidden} more on this day not shown"]`);
    }
    lines.push("  end");
  });
  const notes = [
    m.e.laterCount && `${m.e.laterCount} due after ${m.e.weekEnd}`,
    m.e.undatedCount && `${m.e.undatedCount} with no day`,
    m.e.hiddenInWeek && `${m.e.hiddenInWeek} in week not shown`,
  ].filter(Boolean);
  if (notes.length) lines.push(`  note["Not shown: ${escMermaid(notes.join(", "), 70)}"]`);
  if (m.e.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.e.unreadable} file(s) could not be read"]`);
  return wrapMermaid(m.builtAt, "orders/, done/", lines);
}

function mermaidContext(m) {
  const lines = ["flowchart LR"];
  if (m.f.empty) {
    lines.push('  empty["Nothing there: no readings in state/context.jsonl"]');
    return wrapMermaid(m.builtAt, "state/context.jsonl", lines);
  }
  if (m.f.mermaidHidden > 0) lines.push(`  earlier["${m.f.mermaidHidden} earlier reading(s) not shown"]`);
  let prevId = m.f.mermaidHidden > 0 ? "earlier" : null;
  let prevNull = false;
  const fmt = (v) => (v === null ? "unknown" : v + "%");
  m.f.mermaidPoints.forEach((pt, i) => {
    const nid = "c_" + i;
    const tShort = pt.time.length >= 16 ? pt.time.slice(5, 16).replace("T", " ") : pt.time;
    if (pt.percent === null) {
      lines.push(`  ${nid}["${escMermaid(tShort, 20)}<br/>GAP: conv unknown (null)<br/>5h ${fmt(pt.fiveHour)}, wk ${fmt(pt.week)}"]`);
      if (prevId) lines.push(`  ${prevId} -.-> ${nid}`);
      prevNull = true;
    } else {
      const ses = pt.session ? ` &#40;${escMermaid(pt.session, 16)}&#41;` : "";
      lines.push(`  ${nid}["${escMermaid(tShort, 20)}${ses}<br/>conv ${fmt(pt.percent)}, 5h ${fmt(pt.fiveHour)}, wk ${fmt(pt.week)}"]`);
      if (prevId) lines.push(`  ${prevId} ${prevNull ? "-.->" : "-->"} ${nid}`);
      prevNull = false;
    }
    prevId = nid;
  });
  if (m.f.unreadable > 0) lines.push(`  unr["UNREADABLE: ${m.f.unreadable} line(s) or file could not be read"]`);
  return wrapMermaid(m.builtAt, "state/context.jsonl", lines);
}

// ======================== SVG & HTML BOARD ========================

const hatchDefs = (p) =>
  `<pattern id="${p}-unr" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" class="pat-unr-line" stroke-width="3"/></pattern>` +
  `<pattern id="${p}-late" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)"><line x1="0" y1="0" x2="0" y2="8" class="pat-late-line" stroke-width="2.5"/></pattern>`;

const svgOpen = (w, h, id, title, desc, defs) =>
  `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="${id}"><title id="${id}">${escHtml(title)}</title><desc>${escHtml(desc)}</desc>${defs ? `<defs>${defs}</defs>` : ""}`;

const svgEmpty = (id, title, msg) =>
  `${svgOpen(680, 92, id, title, msg, "")}<rect x="12" y="12" width="656" height="68" rx="8" class="box-empty"/>` +
  `<text x="340" y="42" text-anchor="middle" class="t-muted t-bold">[EMPTY] Nothing there</text>` +
  `<text x="340" y="64" text-anchor="middle" class="t-muted t-sm">${escHtml(msg)}</text></svg>`;

const svgUnr = (x, y, w, n, p) =>
  `<rect x="${x}" y="${y}" width="${w}" height="34" rx="6" fill="url(#${p}-unr)" class="box-unr"/>` +
  `<text x="${x + 12}" y="${y + 22}" class="t-unr t-bold">? [UNREADABLE] ${n} file(s) or record(s) could not be read</text>`;

const makeTable = (caption, headers, rows) =>
  `<table><caption>${escHtml(caption)}</caption><thead><tr>${headers.map((h) => `<th scope="col">${escHtml(h)}</th>`).join("")}</tr></thead><tbody>${rows.join("")}</tbody></table>`;

function renderSectionA(m) {
  if (m.a.empty) {
    return { svg: svgEmpty("svg-who", "Who does what", "No managers, open orders or decisions found."), table: '<p class="empty-note">[EMPTY] Nothing there: no managers, open orders or decisions found.</p>' };
  }
  const visible = m.a.groups.filter((g) => g.kind === "manager" || g.totalOpen > 0);
  const cols = Math.min(3, Math.max(1, visible.length));
  const w = 680;
  const colW = Math.floor((w - 24 - (cols - 1) * 12) / cols);
  let curY = 136;
  const rows = [];
  for (let i = 0; i < visible.length; i += cols) {
    const row = visible.slice(i, i + cols);
    const maxItems = Math.max(1, ...row.map((g) => g.shownOrders.length + (g.hiddenOrders > 0 ? 1 : 0)));
    const h = 74 + maxItems * 24;
    rows.push({ row, y: curY, h });
    curY += h + 16;
  }
  if (m.a.unreadable > 0) curY += 46;

  const p = [
    svgOpen(w, Math.max(180, curY + 8), "svg-who", "Who does what", "Person, orchestrator, managers, helpers and readers with open orders.", hatchDefs("a")),
    `<rect x="210" y="10" width="260" height="44" rx="8" class="box-primary"/>`,
    `<text x="340" y="29" text-anchor="middle" class="t-main t-bold">Person</text>`,
    `<text x="340" y="46" text-anchor="middle" class="t-muted t-xs">${m.a.decisionsCount} waiting in DECISIONS.md</text>`,
    `<line x1="340" y1="54" x2="340" y2="74" class="line-solid"/>`,
    `<rect x="210" y="74" width="260" height="44" rx="8" class="box-card"/>`,
    `<text x="340" y="93" text-anchor="middle" class="t-main t-bold">Orchestrator</text>`,
    `<text x="340" y="110" text-anchor="middle" class="t-muted t-xs">${m.a.totalOpen} open order(s)</text>`,
    rows.length ? `<line x1="340" y1="118" x2="340" y2="136" class="line-solid"/>` : "",
  ];
  for (const rm of rows) {
    rm.row.forEach((g, c) => {
      const x = 12 + c * (colW + 12);
      const tag = g.kind === "manager" ? "[MGR] " : g.kind === "reader" ? "[RDR] " : "[HLP] ";
      const sub = `${g.field ? cleanText(g.field, 24) + ", " : ""}${g.totalOpen} open${g.state !== "active" ? " (" + g.state + ")" : ""}`;
      p.push(
        `<rect x="${x}" y="${rm.y}" width="${colW}" height="${rm.h}" rx="8" class="${g.kind === "manager" && g.state !== "active" ? "box-muted" : "box-card"}"/>`,
        `<text x="${x + 10}" y="${rm.y + 22}" class="t-main t-bold t-sm">${escHtml(cleanText(tag + g.name, 26))}</text>`,
        `<text x="${x + 10}" y="${rm.y + 40}" class="t-muted t-xs">${escHtml(cleanText(sub, 32))}</text>`,
        `<line x1="${x + 8}" y1="${rm.y + 48}" x2="${x + colW - 8}" y2="${rm.y + 48}" class="line-subtle"/>`
      );
      let iy = rm.y + 66;
      if (!g.shownOrders.length) p.push(`<text x="${x + 10}" y="${iy}" class="t-muted t-xs">No open orders</text>`);
      for (const o of g.shownOrders) {
        const late = o.day && o.day < m.refDay;
        const sym = late ? "▲ " : o.state === "back" ? "◆ " : o.state === "out" ? "→ " : "○ ";
        p.push(`<text x="${x + 10}" y="${iy}" class="${late ? "t-late t-xs t-bold" : "t-main t-xs"}">${escHtml(cleanText(sym + o.id + " " + o.title, 28))}</text>`);
        iy += 24;
      }
      if (g.hiddenOrders > 0) p.push(`<text x="${x + 10}" y="${iy}" class="t-muted t-xs">+${g.hiddenOrders} more not shown</text>`);
    });
  }
  if (m.a.unreadable > 0) p.push(svgUnr(12, curY - 40, w - 24, m.a.unreadable, "a"));
  p.push("</svg>");

  const tRows = [
    `<tr><td>Person</td><td>active</td><td>Decisions in DECISIONS.md</td><td>${m.a.decisionsCount} waiting</td></tr>`,
    `<tr><td>Orchestrator</td><td>active</td><td>Routes work and checks answers</td><td>${m.a.totalOpen} open orders</td></tr>`,
    ...visible.map((g) => {
      const sample = g.shownOrders.map((o) => `${o.id} (${o.state}${o.day && o.day < m.refDay ? ", late" : ""})`).join(", ");
      const extra = g.hiddenOrders > 0 ? ` (+${g.hiddenOrders} more not shown)` : "";
      return `<tr><td>${escHtml(g.name)}</td><td>${escHtml(g.kind === "manager" ? g.state : g.kind)}</td><td>${escHtml(g.field || "none")}</td><td>${escHtml((sample || "none") + extra)}</td></tr>`;
    }),
    ...(m.a.unreadable > 0 ? [`<tr class="row-unr"><td>UNREADABLE</td><td>error</td><td>managers/, orders/ or DECISIONS.md</td><td>${m.a.unreadable} unreadable</td></tr>`] : []),
  ];
  return { svg: p.join(""), table: makeTable("Who does what and open orders", ["Role", "Status", "Field", "Open work"], tRows) };
}

function renderSectionB(m) {
  if (m.b.missingRequested) {
    const msg = `Order ${m.b.requestedOrder} was not found in orders/ or done/.`;
    return { svg: svgEmpty("svg-job", "Way of one job", msg), table: `<p class="empty-note">${escHtml(msg)}</p>` };
  }
  if (m.b.empty) {
    return { svg: svgEmpty("svg-job", "Way of one job", "No orders found in orders/ or done/."), table: '<p class="empty-note">[EMPTY] Nothing there: no orders found.</p>' };
  }
  const w = 680;
  const sym = { done: "✓", warn: "?", stopped: "×", pending: "○" };
  const p = [];

  if (m.b.requestedOrder && m.b.rows.length === 1) {
    const row = m.b.rows[0];
    p.push(
      svgOpen(w, m.b.unreadable > 0 ? 196 : 150, "svg-job", `Way of order ${row.order.id}`, `Six stages for order ${row.order.id}.`, hatchDefs("b")),
      `<text x="12" y="24" class="t-main t-bold">${escHtml(cleanText(`Order ${row.order.id}: ${row.order.title}`, 66))}</text>`
    );
    row.stages.forEach((st, s) => {
      const x = 12 + s * 111;
      const cls = st.status === "done" ? "box-done" : st.status === "stopped" ? "box-stop" : st.status === "warn" ? "box-warn" : "box-empty";
      p.push(
        `<rect x="${x}" y="42" width="100" height="86" rx="8" class="${cls}"/>`,
        `<text x="${x + 50}" y="64" text-anchor="middle" class="t-main t-bold t-sm">${sym[st.status]} ${st.label}</text>`,
        `<text x="${x + 50}" y="86" text-anchor="middle" class="t-muted t-xs">${escHtml(cleanText(st.detail, 14))}</text>`,
        `<text x="${x + 50}" y="106" text-anchor="middle" class="t-muted t-xs">[${st.status}]</text>`
      );
      if (s > 0) p.push(`<line x1="${x - 11}" y1="85" x2="${x}" y2="85" class="${st.status === "pending" ? "line-dashed" : "line-solid"}"/>`);
    });
    if (m.b.unreadable > 0) p.push(svgUnr(12, 146, w - 24, m.b.unreadable, "b"));
    p.push("</svg>");
  } else {
    const rowH = 38;
    const h = 54 + m.b.rows.length * rowH + (m.b.hiddenOrders > 0 ? 24 : 0) + (m.b.unreadable > 0 ? 44 : 0);
    const leftW = 240;
    const colW = Math.floor((w - leftW - 24) / 6);
    p.push(svgOpen(w, h, "svg-job", "Way of the last ten jobs", "Stage progress across word, order, out, back, looked and done.", hatchDefs("b")), `<text x="12" y="24" class="t-muted t-bold t-xs">Order</text>`);
    ["word", "order", "out", "back", "looked", "done"].forEach((lbl, s) => {
      p.push(`<text x="${leftW + s * colW + colW / 2}" y="24" text-anchor="middle" class="t-muted t-bold t-xs">${lbl}</text>`);
    });
    p.push(`<line x1="12" y1="32" x2="${w - 12}" y2="32" class="line-subtle"/>`);
    m.b.rows.forEach((row, r) => {
      const y = 38 + r * rowH + 22;
      if (r % 2 === 1) p.push(`<rect x="8" y="${40 + r * rowH}" width="${w - 16}" height="${rowH - 4}" rx="4" class="row-stripe"/>`);
      p.push(`<text x="14" y="${y}" class="t-main t-xs">${escHtml(cleanText(row.order.id + " " + row.order.title, 30))}</text>`);
      row.stages.forEach((st, s) => {
        const cx = leftW + s * colW + colW / 2;
        if (s > 0) {
          const px = leftW + (s - 1) * colW + colW / 2;
          p.push(`<line x1="${px + 12}" y1="${y - 4}" x2="${cx - 12}" y2="${y - 4}" class="${st.status === "pending" ? "line-dashed" : "line-solid"}"/>`);
        }
        const dc = st.status === "done" ? "dot-done" : st.status === "stopped" ? "dot-stop" : st.status === "warn" ? "dot-warn" : "dot-pending";
        p.push(`<circle cx="${cx}" cy="${y - 4}" r="11" class="${dc}"/><text x="${cx}" y="${y}" text-anchor="middle" class="t-dot t-xs">${sym[st.status]}</text>`);
      });
    });
    let fy = 38 + m.b.rows.length * rowH + 18;
    if (m.b.hiddenOrders > 0) { p.push(`<text x="12" y="${fy}" class="t-muted t-xs">Showing last ${m.b.rows.length} of ${m.b.totalOrders} orders (${m.b.hiddenOrders} not shown)</text>`); fy += 24; }
    if (m.b.unreadable > 0) p.push(svgUnr(12, fy - 10, w - 24, m.b.unreadable, "b"));
    p.push("</svg>");
  }

  const tRows = m.b.rows.map((row) =>
    `<tr><td>${escHtml(row.order.id + " " + cleanText(row.order.title, 48))}</td>${row.stages.map((st) => `<td>${escHtml(sym[st.status] + " " + cleanText(st.detail, 48))}</td>`).join("")}</tr>`
  );
  if (m.b.unreadable > 0) tRows.push(`<tr class="row-unr"><td>UNREADABLE</td><td colspan="6">${m.b.unreadable} order or ruling file(s) could not be read</td></tr>`);
  const cap = m.b.requestedOrder
    ? `Stages for order ${m.b.requestedOrder}`
    : `Stages for the last ${m.b.rows.length} of ${m.b.totalOrders} orders${m.b.hiddenOrders > 0 ? ` (${m.b.hiddenOrders} not shown)` : ""}`;
  return { svg: p.join(""), table: makeTable(cap, ["Order", "Word", "Order", "Out", "Back", "Looked", "Done / Proof"], tRows) };
}

function renderSectionC(m) {
  const w = 680;
  const h = 34 + m.c.folders.length * 30 + (m.c.unreadable > 0 ? 44 : 12);
  const maxC = Math.max(1, ...m.c.folders.map((f) => f.count));
  const p = [
    svgOpen(w, h, "svg-folders", "Desk folders", "File counts and oldest open item in each of the twelve desk folders.", hatchDefs("c")),
    `<text x="12" y="20" class="t-muted t-bold t-xs">Folder</text>`,
    `<text x="148" y="20" class="t-muted t-bold t-xs">Files (excludes README.md)</text>`,
    `<text x="440" y="20" class="t-muted t-bold t-xs">Oldest open</text>`,
    `<line x1="12" y1="26" x2="${w - 12}" y2="26" class="line-subtle"/>`,
  ];
  m.c.folders.forEach((f, i) => {
    const y = 34 + i * 30;
    p.push(`<text x="12" y="${y + 18}" class="t-main t-xs t-mono">${escHtml(f.name + "/")}</text>`);
    if (f.status === "unreadable") {
      p.push(`<rect x="148" y="${y + 4}" width="160" height="18" rx="3" fill="url(#c-unr)" class="box-unr"/><text x="316" y="${y + 18}" class="t-unr t-xs t-bold">? UNREADABLE</text>`);
    } else if (f.status === "missing") {
      p.push(`<rect x="148" y="${y + 4}" width="88" height="18" rx="3" class="box-empty"/><text x="244" y="${y + 18}" class="t-muted t-xs">[MISSING]</text>`);
    } else if (f.count === 0) {
      p.push(`<rect x="148" y="${y + 4}" width="4" height="18" rx="2" class="bar-zero"/><text x="160" y="${y + 18}" class="t-muted t-xs">0 [EMPTY]</text>`);
    } else {
      const bw = Math.max(8, Math.round((f.count / maxC) * 220));
      p.push(`<rect x="148" y="${y + 4}" width="${bw}" height="18" rx="3" class="bar-fill"/><text x="${156 + bw}" y="${y + 18}" class="t-main t-xs">${f.count}${f.unreadable > 0 ? ` (? ${f.unreadable} unreadable)` : ""}</text>`);
    }
    const oldTxt = f.oldestOpen ? cleanText(`${f.oldestOpen.label} (${extractDay(f.oldestOpen.stamp) || f.oldestOpen.stamp})`, 28) : "none";
    p.push(`<text x="440" y="${y + 18}" class="t-muted t-xs">${escHtml(oldTxt)}</text>`);
  });
  if (m.c.unreadable > 0) p.push(svgUnr(12, 38 + m.c.folders.length * 30, w - 24, m.c.unreadable, "c"));
  p.push("</svg>");

  const tRows = m.c.folders.map((f) => {
    const st = f.status === "unreadable" ? "? UNREADABLE" : f.status === "missing" ? "missing" : f.unreadable > 0 ? `ok (? ${f.unreadable} unreadable)` : f.count === 0 ? "empty" : "ok";
    const oldest = f.oldestOpen ? `${f.oldestOpen.label} (${extractDay(f.oldestOpen.stamp) || f.oldestOpen.stamp})` : "none";
    return `<tr${f.status === "unreadable" || f.unreadable > 0 ? ' class="row-unr"' : ""}><td>${escHtml(f.name + "/")}</td><td>${escHtml(st)}</td><td>${f.count}</td><td>${escHtml(oldest)}</td></tr>`;
  });
  return { svg: p.join(""), table: makeTable("The twelve desk folders (excludes README.md, empty INDEX.md/LOG.md and generated graphs)", ["Folder", "Status", "Files", "Oldest open"], tRows) };
}

function renderSectionD(m) {
  if (m.d.empty) {
    return { svg: svgEmpty("svg-waiting", "What waits for whom", "Nothing is waiting on the person, a helper, a reader or another order."), table: '<p class="empty-note">[EMPTY] Nothing there: nothing is waiting.</p>' };
  }
  const w = 680;
  const colW = 322;
  let curY = 12;
  const rows = [];
  for (let i = 0; i < m.d.groups.length; i += 2) {
    const row = m.d.groups.slice(i, i + 2);
    const maxItems = Math.max(1, ...row.map((g) => g.items.length + (g.hidden > 0 ? 1 : 0)));
    const h = 60 + maxItems * 24;
    rows.push({ row, y: curY, h });
    curY += h + 14;
  }
  if (m.d.unreadable > 0) curY += 46;

  const p = [svgOpen(w, Math.max(120, curY + 4), "svg-waiting", "What waits for whom", "Open items grouped by who or what they wait for.", hatchDefs("d"))];
  for (const rm of rows) {
    rm.row.forEach((g, c) => {
      const x = 12 + c * (colW + 12);
      p.push(
        `<rect x="${x}" y="${rm.y}" width="${colW}" height="${rm.h}" rx="8" class="${g.total === 0 ? "box-empty" : "box-card"}"/>`,
        `<text x="${x + 12}" y="${rm.y + 24}" class="t-main t-bold t-sm">[${g.symbol}] ${escHtml(cleanText(g.label, 34))} (${g.total})</text>`,
        `<line x1="${x + 10}" y1="${rm.y + 34}" x2="${x + colW - 10}" y2="${rm.y + 34}" class="line-subtle"/>`
      );
      let iy = rm.y + 54;
      if (!g.items.length) p.push(`<text x="${x + 12}" y="${iy}" class="t-muted t-xs">Nothing waiting</text>`);
      for (const it of g.items) {
        const line = g.key === "person"
          ? `• ${cleanText(it.title, 36)}${it.meta ? ` (${cleanText(it.meta, 18)})` : ""}`
          : g.key === "order"
            ? `${it.late ? "▲ " : "○ "}${it.id} waits on ${it.blockers.join(",")}: ${cleanText(it.title, 22)}`
            : `${it.late ? "▲ " : "→ "}${it.id} [${it.state}] ${cleanText(it.title, 28)}`;
        p.push(`<text x="${x + 12}" y="${iy}" class="${it.late ? "t-late t-xs t-bold" : "t-main t-xs"}">${escHtml(cleanText(line, 44))}</text>`);
        iy += 24;
      }
      if (g.hidden > 0) p.push(`<text x="${x + 12}" y="${iy}" class="t-muted t-xs">+${g.hidden} more not shown</text>`);
    });
  }
  if (m.d.unreadable > 0) p.push(svgUnr(12, curY - 40, w - 24, m.d.unreadable, "d"));
  p.push("</svg>");

  const tRows = [];
  for (const g of m.d.groups) {
    if (!g.items.length) tRows.push(`<tr><td>${escHtml(g.label)}</td><td>none</td><td>Nothing waiting</td></tr>`);
    else {
      for (const it of g.items) {
        if (g.key === "person") tRows.push(`<tr><td>${escHtml(g.label)}</td><td>${escHtml(it.title)}</td><td>${escHtml(it.waits || it.meta || "waiting")}</td></tr>`);
        else if (g.key === "order") tRows.push(`<tr><td>${escHtml(g.label)}</td><td>${escHtml(it.id + " " + it.title)}</td><td>${escHtml("waits on " + it.blockers.join(", ") + (it.late ? " [LATE]" : ""))}</td></tr>`);
        else tRows.push(`<tr><td>${escHtml(g.label)}</td><td>${escHtml(it.id + " " + it.title)}</td><td>${escHtml(`${it.forWhom} [${it.state}]${it.late ? " [LATE]" : ""}`)}</td></tr>`);
      }
      if (g.hidden > 0) tRows.push(`<tr><td>${escHtml(g.label)}</td><td>+${g.hidden} more not shown</td><td>capped for readability</td></tr>`);
    }
  }
  if (m.d.unreadable > 0) tRows.push(`<tr class="row-unr"><td>UNREADABLE</td><td>${m.d.unreadable} file(s)</td><td>Could not read DECISIONS.md or order file(s)</td></tr>`);
  return { svg: p.join(""), table: makeTable("What waits for whom", ["Waits for", "Item", "Detail"], tRows) };
}

function renderSectionE(m) {
  if (m.e.empty) {
    return { svg: svgEmpty("svg-week", "The week with its packages", "No dated orders found in orders/ or done/."), table: '<p class="empty-note">[EMPTY] Nothing there: no dated orders found.</p>' };
  }
  const w = 680;
  let curY = 44;
  const laid = m.e.slots.map((slot) => {
    const h = 42 + Math.max(1, slot.shown.length + (slot.hidden > 0 ? 1 : 0)) * 22;
    const y = curY;
    curY += h + 10;
    return { slot, y, h };
  });
  const notes = [
    m.e.laterCount && `${m.e.laterCount} due after ${m.e.weekEnd}`,
    m.e.undatedCount && `${m.e.undatedCount} with no day`,
    m.e.earlierClosedCount && `${m.e.earlierClosedCount} closed before ${m.e.weekStart}`,
    m.e.hiddenInWeek && `${m.e.hiddenInWeek} in week not shown`,
  ].filter(Boolean);
  if (notes.length) curY += 24;
  if (m.e.unreadable > 0) curY += 44;

  const sym = { done: "✓", late: "▲", due: "○", stopped: "×" };
  const p = [
    svgOpen(w, Math.max(160, curY + 8), "svg-week", "The week with its packages", "Orders by day and package showing due, done, late and stopped counts.", hatchDefs("e")),
    `<text x="12" y="20" class="t-main t-bold t-sm">Week ${m.e.weekStart} to ${m.e.weekEnd}</text>`,
    `<text x="12" y="36" class="t-muted t-xs">Reference day: ${m.e.refDay} (${escHtml(m.e.refSource)}). Symbols: ✓ done, ▲ late, ○ due, × stopped</text>`,
  ];
  for (const it of laid) {
    const sl = it.slot;
    const cls = !sl.orders.length ? "box-empty" : sl.late > 0 ? "box-late" : sl.isRef ? "box-primary" : "box-card";
    const title = sl.day === "Earlier" ? "Earlier (late)" : `${sl.weekday} ${sl.day}${sl.isRef ? " [today]" : ""}`;
    const counts = [sl.late && `▲ ${sl.late} late`, sl.due && `○ ${sl.due} due`, sl.done && `✓ ${sl.done} done`, sl.stopped && `× ${sl.stopped} stopped`].filter(Boolean);
    p.push(
      `<rect x="12" y="${it.y}" width="${w - 24}" height="${it.h}" rx="6"${sl.late > 0 ? ' fill="url(#e-late)"' : ""} class="${cls}"/>`,
      `<text x="22" y="${it.y + 20}" class="t-main t-bold t-sm">${escHtml(title)}</text>`,
      `<text x="${w - 22}" y="${it.y + 20}" text-anchor="end" class="t-muted t-xs">${escHtml(counts.join(", ") || "no orders")}</text>`
    );
    let oy = it.y + 42;
    if (!sl.shown.length) p.push(`<text x="26" y="${oy}" class="t-muted t-xs">No orders due on this day</text>`);
    for (const o of sl.shown) {
      const tc = o.status === "late" ? "t-late t-xs t-bold" : o.status === "done" ? "t-done t-xs" : "t-main t-xs";
      p.push(`<text x="26" y="${oy}" class="${tc}">${escHtml(`${sym[o.status]} [${o.status.toUpperCase()}] ${o.id} ${cleanText(o.title, 34)}  |  pkg: ${cleanText(o.pkg, 18)}`)}</text>`);
      oy += 22;
    }
    if (sl.hidden > 0) p.push(`<text x="26" y="${oy}" class="t-muted t-xs">+${sl.hidden} more order(s) on this day not shown</text>`);
  }
  if (notes.length) p.push(`<text x="12" y="${curY - (m.e.unreadable > 0 ? 44 : 0) - 8}" class="t-muted t-xs">Not shown: ${escHtml(notes.join(", "))}</text>`);
  if (m.e.unreadable > 0) p.push(svgUnr(12, curY - 38, w - 24, m.e.unreadable, "e"));
  p.push("</svg>");

  const tRows = m.e.slots.map((sl) => {
    const lbl = sl.day === "Earlier" ? "Earlier (late)" : `${sl.weekday} ${sl.day}${sl.isRef ? " (today)" : ""}`;
    const pkgs = sl.packages.map((pk) => `${pk.name} (${[pk.late && pk.late + " late", pk.due && pk.due + " due", pk.done && pk.done + " done", pk.stopped && pk.stopped + " stopped"].filter(Boolean).join(", ")})`).join("; ");
    return `<tr><td>${escHtml(lbl)}</td><td>${sl.due}</td><td>${sl.done}</td><td>${sl.late > 0 ? "▲ " + sl.late : "0"}</td><td>${escHtml(pkgs || "none")}</td></tr>`;
  });
  if (m.e.unreadable > 0) tRows.push(`<tr class="row-unr"><td>UNREADABLE</td><td colspan="4">${m.e.unreadable} order file(s) could not be read</td></tr>`);
  const cap = `Week ${m.e.weekStart} to ${m.e.weekEnd} (reference day ${m.e.refDay})${notes.length ? ". Not shown: " + notes.join(", ") : ""}`;
  return { svg: p.join(""), table: makeTable(cap, ["Day", "Due", "Done", "Late", "Packages"], tRows) };
}

function renderSectionF(m) {
  if (m.f.empty) {
    return { svg: svgEmpty("svg-context", "Conversation fullness over time", "No readings found in state/context.jsonl."), table: '<p class="empty-note">[EMPTY] Nothing there: no readings in state/context.jsonl.</p>' };
  }
  const pts = m.f.svgPoints;
  const w = 680; const padL = 52; const padR = 46; const padT = 36; const plotW = w - padL - padR; const plotH = 180; const plotB = padT + plotH;
  const h = plotB + 56 + (m.f.svgHidden > 0 ? 20 : 0) + (m.f.unreadable > 0 ? 44 : 0);

  const p = [
    svgOpen(w, h, "svg-context", "Conversation fullness over time", "Conversation percent, five-hour allowance and weekly allowance from state/context.jsonl. Null values are gaps, never zero.", hatchDefs("f")),
    `<line x1="16" y1="16" x2="36" y2="16" class="series-conv"/><circle cx="26" cy="16" r="3.5" class="mark-conv"/><text x="42" y="20" class="t-main t-xs">Conversation % (solid, circle)</text>`,
    `<line x1="230" y1="16" x2="250" y2="16" class="series-5h"/><rect x="237" y="13" width="6" height="6" class="mark-5h"/><text x="256" y="20" class="t-main t-xs">5-hour % (dashed, square)</text>`,
    `<line x1="432" y1="16" x2="452" y2="16" class="series-wk"/><polygon points="442,12 446,19 438,19" class="mark-wk"/><text x="458" y="20" class="t-main t-xs">Week % (dotted, triangle)</text>`,
  ];
  for (const pct of [0, 25, 50, 75, 100]) {
    const y = plotB - (pct / 100) * plotH;
    p.push(`<line x1="${padL}" y1="${y}" x2="${w - padR}" y2="${y}" class="line-grid"/><text x="${padL - 8}" y="${y + 4}" text-anchor="end" class="t-muted t-xs">${pct}%</text>`);
  }
  p.push(`<line x1="${padL}" y1="${padT}" x2="${padL}" y2="${plotB}" class="line-axis"/><line x1="${padL}" y1="${plotB}" x2="${w - padR}" y2="${plotB}" class="line-axis"/>`);

  if (pts.length) {
    const xAt = (i) => (pts.length === 1 ? padL + plotW / 2 : padL + (i / (pts.length - 1)) * plotW);
    const yAt = (v) => plotB - (Math.max(0, Math.min(100, v)) / 100) * plotH;
    const drawSeries = (field, lCls, mKind) => {
      let d = ""; let open = false;
      pts.forEach((pt, i) => {
        if (pt[field] === null) { open = false; return; }
        d += `${open ? " L " : " M "}${xAt(i).toFixed(1)} ${yAt(pt[field]).toFixed(1)}`;
        open = true;
      });
      if (d) p.push(`<path d="${d.trim()}" fill="none" class="${lCls}"/>`);
      pts.forEach((pt, i) => {
        if (pt[field] === null) return;
        const x = xAt(i); const y = yAt(pt[field]);
        if (mKind === "circle") p.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4" class="mark-conv"/>`);
        else if (mKind === "square") p.push(`<rect x="${(x - 3.5).toFixed(1)}" y="${(y - 3.5).toFixed(1)}" width="7" height="7" class="mark-5h"/>`);
        else p.push(`<polygon points="${x.toFixed(1)},${(y - 4.5).toFixed(1)} ${(x + 4).toFixed(1)},${(y + 3.5).toFixed(1)} ${(x - 4).toFixed(1)},${(y + 3.5).toFixed(1)}" class="mark-wk"/>`);
      });
    };
    drawSeries("week", "series-wk", "triangle");
    drawSeries("fiveHour", "series-5h", "square");
    drawSeries("percent", "series-conv", "circle");
    pts.forEach((pt, i) => {
      if (pt.percent !== null) return;
      const x = xAt(i).toFixed(1);
      p.push(`<line x1="${x}" y1="${padT}" x2="${x}" y2="${plotB}" class="line-gap"/><text x="${x}" y="${padT + 14}" text-anchor="middle" class="t-muted t-xs">gap</text>`);
    });
    const ticks = Math.min(6, pts.length);
    const seen = new Set();
    for (let t = 0; t < ticks; t++) {
      const idx = ticks === 1 ? 0 : Math.round((t / (ticks - 1)) * (pts.length - 1));
      if (seen.has(idx)) continue;
      seen.add(idx);
      const lbl = pts[idx].time.length >= 16 ? pts[idx].time.slice(5, 16).replace("T", " ") : pts[idx].time;
      const anchor = idx === 0 && pts.length > 1 ? "start" : idx === pts.length - 1 && pts.length > 1 ? "end" : "middle";
      p.push(`<text x="${xAt(idx).toFixed(1)}" y="${plotB + 18}" text-anchor="${anchor}" class="t-muted t-xs">${escHtml(cleanText(lbl, 14))}</text>`);
    }
  } else p.push(`<text x="340" y="${padT + 90}" text-anchor="middle" class="t-muted t-sm">No valid numeric readings</text>`);

  let fy = plotB + 42;
  if (m.f.svgHidden > 0) { p.push(`<text x="12" y="${fy}" class="t-muted t-xs">Showing last ${pts.length} of ${m.f.totalPoints} readings (${m.f.svgHidden} earlier not shown)</text>`); fy += 20; }
  if (m.f.unreadable > 0) p.push(svgUnr(12, fy - 8, w - 24, m.f.unreadable, "f"));
  p.push("</svg>");

  const fmt = (v) => (v === null ? "unknown (gap)" : v + "%");
  const tRows = m.f.tablePoints.map((pt) =>
    `<tr><td>${escHtml(pt.time)}</td><td>${escHtml(pt.session || "none")}</td><td>${fmt(pt.percent)}</td><td>${fmt(pt.fiveHour)}</td><td>${fmt(pt.week)}</td></tr>`
  );
  if (m.f.unreadable > 0) tRows.push(`<tr class="row-unr"><td>UNREADABLE</td><td colspan="4">${m.f.unreadable} line(s) or file could not be read</td></tr>`);
  const cap = `Conversation and allowance readings from state/context.jsonl${m.f.tableHidden > 0 ? ` (last ${m.f.tablePoints.length} of ${m.f.totalPoints}, ${m.f.tableHidden} earlier not shown)` : ""}`;
  return { svg: p.join(""), table: makeTable(cap, ["Time", "Session", "Conversation", "5-hour", "Week"], tRows) };
}

function buildBoardHtml(m) {
  const sections = [
    ["who", "card", "a. Who does what", "managers/, orders/, done/, DECISIONS.md", "Table: who does what", renderSectionA(m)],
    ["job", "card", "b. The way of one job", "orders/, done/, RULINGS.md, rulings/", "Table: job stages", renderSectionB(m)],
    ["folders", "card", "c. The folders", "the twelve desk folders", "Table: folder counts", renderSectionC(m)],
    ["waiting", "card", "d. What waits for whom", "DECISIONS.md, orders/, done/", "Table: waiting items", renderSectionD(m)],
    ["week", "card", "e. The week with its packages", "orders/, done/", "Table: week packages", renderSectionE(m)],
    ["context", "card", "f. Conversation fullness over time", "state/context.jsonl", "Table: context readings", renderSectionF(m)],
  ];
  const unrBanner = m.totalUnreadable > 0
    ? `<div class="alert-unr" role="alert"><strong>? UNREADABLE:</strong> ${m.totalUnreadable} file(s) or record(s) could not be read (${escHtml(
        m.unreadableList.slice(0, 6).map((u) => `${u.path}: ${u.reason}`).join("; ") + (m.unreadableList.length > 6 ? `; +${m.unreadableList.length - 6} more` : "")
      )}).</div>`
    : "";

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Desk board</title>
<style>
:root {
  color-scheme: light dark;
  --bg: #f8f9fa; --surface: #ffffff; --surface-alt: #f1f3f5; --text: #161a1d; --muted: #495057;
  --border: #adb5bd; --border-subtle: #dee2e6; --primary: #1b4965; --primary-bg: #e7f1f8;
  --done: #1b5e20; --done-bg: #e8f5e9; --late: #9b1c1c; --late-bg: #fdecec;
  --warn: #7c4a03; --warn-bg: #fff4e0; --stop: #495057; --stop-bg: #e9ecef;
  --unr: #7a1c1c; --unr-bg: #fce8e8; --bar: #2b597a;
  --series-conv: #1b4965; --series-5h: #7c4a03; --series-wk: #1b5e20;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #111418; --surface: #1b2027; --surface-alt: #232933; --text: #f1f3f5; --muted: #b8c0cc;
    --border: #5c6773; --border-subtle: #323a45; --primary: #8ecae6; --primary-bg: #1c3140;
    --done: #81c784; --done-bg: #18301d; --late: #ff8a80; --late-bg: #3b1818;
    --warn: #ffd166; --warn-bg: #382a10; --stop: #adb5bd; --stop-bg: #2a3038;
    --unr: #ff9e9e; --unr-bg: #3f1919; --bar: #6ca6cd;
    --series-conv: #8ecae6; --series-5h: #ffd166; --series-wk: #81c784;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; padding: 0; max-width: 100%; overflow-x: hidden; background: var(--bg); color: var(--text); font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 15px; line-height: 1.45; }
.wrap { width: 100%; max-width: 960px; margin: 0 auto; padding: 16px 12px 40px; }
header { border-bottom: 1px solid var(--border); padding-bottom: 12px; margin-bottom: 16px; }
h1 { margin: 0 0 4px; font-size: 1.45rem; }
.meta { margin: 0 0 10px; color: var(--muted); font-size: 0.9rem; overflow-wrap: anywhere; }
.summary { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.pill { padding: 4px 10px; border: 1px solid var(--border); border-radius: 999px; background: var(--surface); font-size: 0.85rem; font-weight: 600; }
.pill-late { border-color: var(--late); color: var(--late); background: var(--late-bg); }
.pill-unr { border-color: var(--unr); color: var(--unr); background: var(--unr-bg); }
nav { display: flex; flex-wrap: wrap; gap: 6px; }
nav a { color: var(--primary); text-decoration: none; border: 1px solid var(--border-subtle); background: var(--surface); border-radius: 6px; padding: 4px 9px; font-size: 0.85rem; }
nav a:hover, nav a:focus { text-decoration: underline; border-color: var(--primary); }
.alert-unr { margin: 12px 0; padding: 10px 12px; border: 2px dashed var(--unr); background: var(--unr-bg); color: var(--unr); border-radius: 8px; overflow-wrap: anywhere; }
main { display: grid; grid-template-columns: 1fr; gap: 18px; }
section.card { background: var(--surface); border: 1px solid var(--border-subtle); border-radius: 10px; padding: 14px 12px; min-width: 0; }
section.card h2 { margin: 0 0 4px; font-size: 1.12rem; }
.src-line { margin: 0 0 10px; color: var(--muted); font-size: 0.82rem; overflow-wrap: anywhere; }
.chart { width: 100%; max-width: 100%; height: auto; display: block; margin-bottom: 12px; }
details { border-top: 1px solid var(--border-subtle); padding-top: 8px; }
summary { cursor: pointer; font-size: 0.88rem; font-weight: 600; color: var(--muted); margin-bottom: 6px; }
.table-wrap, .pic { width: 100%; max-width: 100%; overflow-x: auto; }
.pic:focus-visible { outline: 2px solid var(--text); outline-offset: 2px; }
@media (max-width: 760px) { .pic svg.chart { width: 780px; max-width: none; } .slide { display: block; } }
table { width: 100%; border-collapse: collapse; font-size: 0.82rem; }
caption { text-align: left; color: var(--muted); font-size: 0.8rem; margin-bottom: 6px; overflow-wrap: anywhere; }
th, td { border: 1px solid var(--border-subtle); padding: 5px 7px; text-align: left; vertical-align: top; }
td { overflow-wrap: break-word; }
th { background: var(--surface-alt); font-weight: 600; white-space: nowrap; }
.row-unr td { background: var(--unr-bg); color: var(--unr); font-weight: 600; }
.empty-note { margin: 6px 0 0; color: var(--muted); font-size: 0.86rem; }
.box-card { fill: var(--surface-alt); stroke: var(--border); stroke-width: 1.2; }
.box-primary { fill: var(--primary-bg); stroke: var(--primary); stroke-width: 1.8; }
.box-done { fill: var(--done-bg); stroke: var(--done); stroke-width: 1.6; }
.box-late { stroke: var(--late); stroke-width: 2; stroke-dasharray: 6 3; }
.box-warn { fill: var(--warn-bg); stroke: var(--warn); stroke-width: 1.6; stroke-dasharray: 4 3; }
.box-stop { fill: var(--stop-bg); stroke: var(--stop); stroke-width: 1.5; stroke-dasharray: 6 2 2 2; }
.box-muted { fill: var(--surface-alt); stroke: var(--border); stroke-width: 1; stroke-dasharray: 3 3; }
.box-empty { fill: var(--surface); stroke: var(--border); stroke-width: 1.2; stroke-dasharray: 4 4; }
.box-unr { stroke: var(--unr); stroke-width: 2; stroke-dasharray: 5 3; }
.pat-unr-line { stroke: var(--unr-bg); } .pat-late-line { stroke: var(--late-bg); }
.row-stripe { fill: var(--surface-alt); } .bar-fill { fill: var(--bar); } .bar-zero { fill: var(--border); }
.line-solid { stroke: var(--border); stroke-width: 1.6; } .line-dashed { stroke: var(--border); stroke-width: 1.4; stroke-dasharray: 4 4; }
.line-subtle { stroke: var(--border-subtle); stroke-width: 1; } .line-grid { stroke: var(--border-subtle); stroke-width: 1; stroke-dasharray: 2 3; }
.line-axis { stroke: var(--muted); stroke-width: 1.5; } .line-gap { stroke: var(--muted); stroke-width: 1.2; stroke-dasharray: 3 3; }
.dot-done { fill: var(--done-bg); stroke: var(--done); stroke-width: 1.8; } .dot-warn { fill: var(--warn-bg); stroke: var(--warn); stroke-width: 1.8; }
.dot-stop { fill: var(--stop-bg); stroke: var(--stop); stroke-width: 1.6; } .dot-pending { fill: var(--surface); stroke: var(--border); stroke-width: 1.4; stroke-dasharray: 3 2; }
.series-conv { stroke: var(--series-conv); stroke-width: 2.4; } .series-5h { stroke: var(--series-5h); stroke-width: 2; stroke-dasharray: 8 4; } .series-wk { stroke: var(--series-wk); stroke-width: 2; stroke-dasharray: 2 4; }
.mark-conv { fill: var(--series-conv); } .mark-5h { fill: var(--series-5h); } .mark-wk { fill: var(--series-wk); }
.slide { color: var(--muted); font-size: 0.85rem; margin: 0 0 6px; }
@media (min-width: 761px) { .slide { display: none; } }
.t-main { fill: var(--text); font-size: 13px; } .t-muted { fill: var(--muted); font-size: 12px; }
.t-late { fill: var(--late); } .t-done { fill: var(--done); } .t-unr { fill: var(--unr); font-size: 12px; }
.t-dot { fill: var(--text); font-weight: 700; } .t-bold { font-weight: 700; } .t-sm { font-size: 12.5px; } .t-xs { font-size: 11px; }
.t-mono { font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; }
</style>
</head>
<body>
<div class="wrap">
  <header>
    <h1>Desk board</h1>
    <p class="meta">Built ${escHtml(m.builtAt)} from local desk files. Offline page, nothing sent. Reference day: ${escHtml(m.refDay)} (${escHtml(m.refSource)}).</p>
    <div class="summary">
      <span class="pill">Open orders: ${m.a.totalOpen}</span>
      <span class="pill">Waiting for you: ${m.a.decisionsCount}</span>
      <span class="pill${m.e.totalLate > 0 ? " pill-late" : ""}">Late: ${m.e.totalLate}</span>
      <span class="pill${m.totalUnreadable > 0 ? " pill-unr" : ""}">Unreadable: ${m.totalUnreadable}</span>
    </div>
    <nav aria-label="Jump to chart">
      <a href="#who">Who does what</a><a href="#job">Job path</a><a href="#folders">Folders</a>
      <a href="#waiting">Waiting</a><a href="#week">Week</a><a href="#context">Context</a>
    </nav>
    ${unrBanner}
  </header>
  <main>
    ${sections.map(([id, cls, h2, src, sum, sec]) => `<section id="${id}" class="${cls}"><h2>${h2}</h2><p class="src-line">Built ${escHtml(m.builtAt)} from ${src}.</p><p class="slide">Slide the picture sideways. The table below says the same.</p><div class="pic" tabindex="0" role="region" aria-label="${h2}, picture">${sec.svg}</div><details open><summary>${sum}</summary><div class="table-wrap">${sec.table}</div></details></section>`).join("\n    ")}
  </main>
</div>
</body>
</html>
`;
}

// ======================== SAFE ATOMIC OUTPUT ========================

function ensureSafeOutputDir(deskReal, relParts) {
  let cur = deskReal;
  for (const part of relParts) {
    cur = path.join(cur, part);
    let lst = null;
    try { lst = fs.lstatSync(cur); } catch (err) { if (err.code !== "ENOENT") throw new Error(`cannot inspect ${part}: ${err.message}`); }
    if (lst) {
      if (lst.isSymbolicLink()) {
        if (!checkSymlinkInDesk(deskReal, cur)) throw new Error("link points outside desk: " + part);
        if (!fs.statSync(cur).isDirectory()) throw new Error("file where a folder should be: " + part);
      } else if (!lst.isDirectory()) throw new Error("file where a folder should be: " + part);
    } else fs.mkdirSync(cur);
  }
  return cur;
}

function writeAtomic(deskReal, destPath, content) {
  let lst = null;
  try { lst = fs.lstatSync(destPath); } catch (err) { if (err.code !== "ENOENT") throw err; }
  if (lst) {
    if (lst.isSymbolicLink() && !checkSymlinkInDesk(deskReal, destPath)) throw new Error("link points outside desk: " + path.basename(destPath));
    if (lst.isDirectory()) throw new Error("folder where a file should be: " + path.basename(destPath));
  }
  const tmpPath = path.join(path.dirname(destPath), `.${path.basename(destPath)}.tmp.${process.pid}.${crypto.randomBytes(6).toString("hex")}`);
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", flag: "wx" });
  try { fs.renameSync(tmpPath, destPath); } catch (err) {
    try { fs.unlinkSync(tmpPath); } catch (_e) { /* ignore */ }
    throw err;
  }
}

function fail2(msg) {
  process.stderr.write("could not look: " + msg + "\n");
  process.exit(2);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) { process.stderr.write("error: " + opts.error + "\n"); process.exit(1); }
  if (opts.help) { printHelp(); process.exit(0); }

  let deskReal;
  try {
    if (!fs.statSync(opts.desk).isDirectory()) fail2("desk path is not a folder");
    deskReal = fs.realpathSync(opts.desk);
    fs.accessSync(deskReal, fs.constants.R_OK);
  } catch (err) { fail2("desk folder cannot be read: " + err.message); }

  const realNow = new Date();
  const builtAt = opts.now && opts.now.includes("T") ? opts.now : formatLocalIso(realNow);
  const data = readDesk(deskReal);
  const model = buildModel(data, opts, builtAt, chooseReferenceDay(data, opts.now, realNow));

  const outputs = [
    ["who-does-what.md", mermaidWhoDoesWhat(model)],
    ["job-path.md", mermaidJobPath(model)],
    ["folders.md", mermaidFolders(model)],
    ["waiting.md", mermaidWaiting(model)],
    ["week.md", mermaidWeek(model)],
    ["context.md", mermaidContext(model)],
  ];
  const boardHtml = buildBoardHtml(model);

  try {
    const graphsDir = ensureSafeOutputDir(deskReal, ["reports", "graphs"]);
    for (const [name, content] of outputs) writeAtomic(deskReal, path.join(graphsDir, name), content);
    writeAtomic(deskReal, path.join(deskReal, "reports", "board.html"), boardHtml);
  } catch (err) { fail2("could not write reports: " + err.message); }

  if (model.b.missingRequested) {
    process.stdout.write(`order not found: ${opts.order} is not in orders/ or done/; built 6 graphs and reports/board.html.\n`);
    process.exit(1);
  }
  if (model.totalUnreadable > 0) {
    process.stdout.write(`unreadable: ${model.totalUnreadable} file(s) or record(s) could not be read; built 6 graphs and reports/board.html.\n`);
    process.exit(1);
  }
  if (!data.hasAnyData) {
    process.stdout.write("nothing there: desk has no records; built 6 empty graphs and reports/board.html.\n");
    process.exit(0);
  }
  process.stdout.write("all well: built 6 graphs in reports/graphs/ and reports/board.html.\n");
  process.exit(0);
}

main();
