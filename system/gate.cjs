// Checks whether the computer and weekly allowance are free enough to start work.
"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const crypto = require("crypto");
const { execFileSync } = require("child_process");

const HELP = [
  "gate.cjs: check whether the computer and weekly allowance are free enough to start work.",
  "Use: node gate.cjs [--desk DIR] [--sample-ms N] [check | status]",
  "Measures processor use and memory (on a Mac it asks macOS), and reads state/context.jsonl from the last hour.",
  "Exits 0 for yes, 1 for no, 2 for unknown, and writes state/gate.json. A no is the answer.",
  "Never starts any job, never leaves the desk, never follows outside links, never sends anything.",
].join("\n");

const DEFAULTS = {
  maxCpu: 80,
  maxMemory: 90,
  maxWeek: 85,
  sampleMs: 2000,
  contextMaxAgeMinutes: 60,
};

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
  } catch { /* ignore log write errors after reporting state error */ }
}

function readLimits(desk, sampleOverride) {
  const sp = safePath(desk, "state", "gate-limits.json");
  if (sp.err) return { err: "state/gate-limits.json: " + sp.err };
  const limits = { ...DEFAULTS };
  let fromFile = false;
  try {
    const raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { err: "state/gate-limits.json must be a JSON object" };
    }
    for (const k of ["maxCpu", "maxMemory", "maxWeek", "sampleMs", "contextMaxAgeMinutes"]) {
      if (parsed[k] !== undefined) {
        if (typeof parsed[k] !== "number" || !Number.isFinite(parsed[k])) {
          return { err: `state/gate-limits.json has invalid ${k}` };
        }
        limits[k] = parsed[k];
      }
    }
    if (limits.sampleMs < 50 || limits.sampleMs > 30000) {
      return { err: "state/gate-limits.json sampleMs must be 50 to 30000" };
    }
    if (limits.contextMaxAgeMinutes <= 0) {
      return { err: "state/gate-limits.json contextMaxAgeMinutes must be positive" };
    }
    fromFile = true;
  } catch (err) {
    if (err.code !== "ENOENT") return { err: "state/gate-limits.json: " + err.message };
  }
  if (sampleOverride !== undefined) {
    const n = Number(sampleOverride);
    if (!Number.isFinite(n) || n < 50 || n > 30000) {
      return { err: "invalid --sample-ms (use 50 to 30000)" };
    }
    limits.sampleMs = n;
  }
  return { limits, fromFile };
}

function readContextWeek(desk, clock, maxAgeMinutes) {
  const sp = safePath(desk, "state", "context.jsonl");
  if (sp.err) return { err: "state/context.jsonl: " + sp.err };
  let raw;
  try {
    raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    if (err.code === "ENOENT") {
      return { week: null, note: "allowance unknown (nothing there in state/context.jsonl)" };
    }
    return { err: "state/context.jsonl: " + err.message };
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) {
    return { week: null, note: "allowance unknown (state/context.jsonl is empty)" };
  }
  let latest = null;
  let latestMs = -Infinity;
  for (let i = 0; i < lines.length; i++) {
    let obj;
    try {
      obj = JSON.parse(lines[i]);
    } catch {
      return { err: `state/context.jsonl line ${i + 1} is broken or half-written` };
    }
    if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
      return { err: `state/context.jsonl line ${i + 1} is not a JSON object` };
    }
    const t = Date.parse(obj.time);
    if (typeof obj.time !== "string" || Number.isNaN(t)) {
      return { err: `state/context.jsonl line ${i + 1} has invalid time` };
    }
    if (obj.week !== null && obj.week !== undefined && (typeof obj.week !== "number" || !Number.isFinite(obj.week))) {
      return { err: `state/context.jsonl line ${i + 1} has invalid week value` };
    }
    if (t >= latestMs) {
      latestMs = t;
      latest = obj;
    }
  }
  const ageMs = clock.ms - latestMs;
  if (ageMs < -60000 || ageMs > maxAgeMinutes * 60 * 1000) {
    return { week: null, note: "allowance unknown (no state/context.jsonl line from the last hour)" };
  }
  if (latest.week === null || latest.week === undefined) {
    return { week: null, note: "allowance unknown (week is null in state/context.jsonl)" };
  }
  return { week: latest.week, note: `week ${latest.week}%` };
}

function sumCpuTimes(cpus) {
  let total = 0;
  let idle = 0;
  for (const c of cpus) {
    if (!c || !c.times) return null;
    const t = c.times;
    const sum = (t.user || 0) + (t.nice || 0) + (t.sys || 0) + (t.idle || 0) + (t.irq || 0);
    total += sum;
    idle += t.idle || 0;
  }
  return { total, idle };
}

function measureCpu(sampleMs) {
  return new Promise((resolve) => {
    let start;
    try {
      const c1 = os.cpus();
      if (!Array.isArray(c1) || c1.length === 0) return resolve({ err: "could not read processor counters" });
      start = sumCpuTimes(c1);
      if (!start) return resolve({ err: "invalid processor counters" });
    } catch (err) {
      return resolve({ err: "processor counters: " + err.message });
    }
    setTimeout(() => {
      try {
        const c2 = os.cpus();
        if (!Array.isArray(c2) || c2.length === 0) return resolve({ err: "could not read processor counters" });
        const end = sumCpuTimes(c2);
        if (!end) return resolve({ err: "invalid processor counters" });
        const dTotal = end.total - start.total;
        const dIdle = end.idle - start.idle;
        if (dTotal <= 0) return resolve({ err: "processor counters did not advance" });
        const pct = Math.max(0, Math.min(100, Math.round(((dTotal - dIdle) / dTotal) * 1000) / 10));
        resolve({ cpu: pct });
      } catch (err) {
        resolve({ err: "processor counters: " + err.message });
      }
    }, sampleMs);
  });
}

// On a Mac, os.freemem() counts only memory nothing has touched, so a healthy Mac looks full.
// macOS says itself how much is free. Its answer is read here, and no answer is an error.
function readMacMemory(text) {
  const m = /memory free percentage:\s*(\d{1,3})%/i.exec(String(text || ""));
  const free = m ? Number(m[1]) : NaN;
  if (!Number.isFinite(free) || free > 100) return { err: "could not read the memory answer of macOS" };
  return { memory: 100 - free };
}

function measureMemory() {
  if (process.platform === "darwin") {
    try {
      return readMacMemory(execFileSync("/usr/bin/memory_pressure", ["-Q"], { encoding: "utf8", timeout: 5000 }));
    } catch (err) {
      return { err: "memory of macOS: " + err.message.split("\n")[0] };
    }
  }
  try {
    const total = os.totalmem();
    const free = os.freemem();
    if (!Number.isFinite(total) || total <= 0 || !Number.isFinite(free) || free < 0 || free > total) {
      return { err: "could not read memory counters" };
    }
    const pct = Math.max(0, Math.min(100, Math.round(((total - free) / total) * 1000) / 10));
    return { memory: pct };
  } catch (err) {
    return { err: "memory counters: " + err.message };
  }
}

function cmdStatus(desk) {
  const sp = safePath(desk, "state", "gate.json");
  if (sp.err) {
    console.log("Could not read state/gate.json: " + sp.err);
    return 2;
  }
  let raw;
  try {
    raw = fs.readFileSync(sp.full, "utf8").replace(/^\uFEFF/, "");
  } catch (err) {
    if (err.code === "ENOENT") {
      console.log("Nothing there: no state/gate.json yet.");
      return 0;
    }
    console.log("Could not read state/gate.json: " + err.message);
    return 2;
  }
  let data;
  try {
    data = JSON.parse(raw);
  } catch (err) {
    console.log("Could not read state/gate.json: " + err.message);
    return 2;
  }
  if (!data || !["yes", "no", "unknown"].includes(data.answer)) {
    console.log("Could not read state/gate.json: invalid answer field.");
    return 2;
  }
  if (data.answer === "yes") {
    console.log(`All well: last gate yes at ${data.time} (${data.why}).`);
    return 0;
  }
  if (data.answer === "no") {
    console.log(`Gate no: last gate no at ${data.time} (${data.why}).`);
    return 1;
  }
  console.log(`Could not read / unknown: last gate unknown at ${data.time} (${data.why}).`);
  return 2;
}

async function cmdCheck(desk, clock, opts) {
  const limRes = readLimits(desk, opts["sample-ms"]);
  let cpu = null;
  let memory = null;
  let week = null;
  const unknowns = [];

  if (limRes.err) {
    unknowns.push(limRes.err);
  }

  const sampleMs = limRes.err ? DEFAULTS.sampleMs : limRes.limits.sampleMs;
  const [cpuRes, memRes] = await Promise.all([measureCpu(sampleMs), Promise.resolve(measureMemory())]);
  if (cpuRes.err) unknowns.push(cpuRes.err);
  else cpu = cpuRes.cpu;
  if (memRes.err) unknowns.push(memRes.err);
  else memory = memRes.memory;

  let allowanceNote = "allowance unknown";
  const maxAge = limRes.err ? DEFAULTS.contextMaxAgeMinutes : limRes.limits.contextMaxAgeMinutes;
  const ctxRes = readContextWeek(desk, clock, maxAge);
  if (ctxRes.err) {
    unknowns.push(ctxRes.err);
  } else {
    week = ctxRes.week;
    allowanceNote = ctxRes.note;
  }

  let answer;
  let exitCode;
  let why;

  if (unknowns.length > 0) {
    answer = "unknown";
    exitCode = 2;
    why = unknowns.join("; ");
  } else {
    const lim = limRes.limits;
    const reasons = [];
    if (cpu >= lim.maxCpu) reasons.push(`cpu ${cpu}% >= limit ${lim.maxCpu}%`);
    if (memory >= lim.maxMemory) reasons.push(`memory ${memory}% >= limit ${lim.maxMemory}%`);
    if (week !== null && week >= lim.maxWeek) reasons.push(`week ${week}% >= limit ${lim.maxWeek}%`);
    if (reasons.length > 0) {
      answer = "no";
      exitCode = 1;
      why = reasons.join("; ") + (week === null ? "; " + allowanceNote : "");
    } else {
      answer = "yes";
      exitCode = 0;
      why = `cpu ${cpu}%, memory ${memory}%, ${allowanceNote}`;
    }
  }

  const record = {
    time: clock.iso,
    answer,
    cpu,
    memory,
    week,
    why,
  };
  const wr = atomicWrite(desk, "state/gate.json", JSON.stringify(record, null, 2) + "\n");
  if (wr.err) {
    console.log("Could not read or write state/gate.json: " + wr.err);
    return 2;
  }
  appendLog(desk, clock.iso, "gate", answer, why);

  if (answer === "yes") {
    console.log(`All well: gate yes (${why}).`);
    return 0;
  }
  if (answer === "no") {
    console.log(`Gate no: ${why}.`);
    return 1;
  }
  console.log(`Could not read / unknown: ${why}.`);
  return 2;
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

async function main() {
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
  const cmd = pos[0] || "check";
  if (cmd === "status") process.exit(cmdStatus(deskRes.desk));
  if (cmd === "check") process.exit(await cmdCheck(deskRes.desk, clock, opts));
  console.log("Unknown command: " + cmd + ". Use --help.");
  process.exit(1);
}

if (require.main === module) main();
else module.exports = { readMacMemory, measureMemory };
