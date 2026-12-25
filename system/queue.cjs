// Lists waiting orders in runnable order and names the next one after asking gate.cjs.
"use strict";

const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const HELP = [
  "queue.cjs: list waiting orders in runnable order and name the next one after asking gate.cjs.",
  "Use: node queue.cjs [--desk DIR] list | next [--sample-ms N]",
  "Ready orders come first, then by due day, then by number; missing dependencies and cycles are named.",
  "Next asks gate.cjs beside this file and prints the next ready order without starting it.",
  "Never starts any order, never leaves the desk, never follows outside links, never sends anything.",
].join("\n");

const STATES = new Set(["waiting", "out", "back", "done", "stopped"]);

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
    if (colon <= 0) return { err: "bad head line: " + line };
    const key = line.slice(0, colon).trim();
    if (!key) return { err: "empty head key" };
    const rest = line.slice(colon + 1);
    if (rest.length > 0 && rest[0] !== " ") return { err: "head line needs colon and space: " + line };
    map[key] = rest.length ? rest.slice(1) : "";
  }
  return { map };
}

function padId(raw) {
  const m = /^0*(\d+)$/.exec(String(raw || "").trim());
  if (!m) return null;
  return m[1].padStart(4, "0");
}

function scanOrdersDir(desk, relDir, strict) {
  const sp = safePath(desk, relDir);
  if (sp.err) return { err: `${relDir}/: ${sp.err}` };
  if (!fs.existsSync(sp.full)) return { exists: false, orders: [], unreadable: [] };
  let names;
  try {
    names = fs.readdirSync(sp.full);
  } catch (err) {
    return { err: `${relDir}/: ${err.message}` };
  }
  const orders = [];
  const unreadable = [];
  for (const name of names.sort()) {
    if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
    const fp = safePath(desk, relDir, name);
    if (fp.err) {
      if (strict) unreadable.push({ file: `${relDir}/${name}`, err: fp.err });
      continue;
    }
    let raw;
    try {
      const st = fs.statSync(fp.full);
      if (!st.isFile()) continue;
      raw = fs.readFileSync(fp.full, "utf8");
    } catch (err) {
      if (strict) unreadable.push({ file: `${relDir}/${name}`, err: err.message });
      continue;
    }
    const parsed = parseHead(raw);
    if (parsed.err) {
      if (strict) unreadable.push({ file: `${relDir}/${name}`, err: parsed.err });
      continue;
    }
    const m = parsed.map;
    if (!strict && !("state" in m && STATES.has(m.state))) continue;
    const id = padId(m.id);
    if (!id || !STATES.has(m.state)) {
      unreadable.push({ file: `${relDir}/${name}`, err: "missing or invalid id or state" });
      continue;
    }
    const day = (m.day || "").trim();
    if (day && !validDay(day)) {
      unreadable.push({ file: `${relDir}/${name}`, err: `invalid day "${day}"` });
      continue;
    }
    const afterRaw = (m.after || "").split(",").map((s) => s.trim()).filter(Boolean);
    const after = [];
    const badAfter = [];
    for (const token of afterRaw) {
      const pid = padId(token);
      if (pid) after.push(pid);
      else badAfter.push(token);
    }
    orders.push({
      dir: relDir,
      file: `${relDir}/${name}`,
      id,
      num: Number(id),
      title: m.title || name,
      forWhom: m.for || "",
      state: m.state,
      after,
      badAfter,
      day,
      looked: (m.looked || "").trim(),
      proof: (m.proof || "").trim(),
    });
  }
  return { exists: true, orders, unreadable };
}

function loadAllOrders(desk) {
  const ordersScan = scanOrdersDir(desk, "orders", true);
  if (ordersScan.err) return { err: ordersScan.err };
  const doneScan = scanOrdersDir(desk, "done", true);
  if (doneScan.err) return { err: doneScan.err };
  const archScan = scanOrdersDir(desk, "archive", false);
  const archDoneScan = scanOrdersDir(desk, "archive/done", false);

  const unreadable = [...ordersScan.unreadable, ...doneScan.unreadable];
  const byId = new Map();
  const problems = [];

  for (const list of [archScan.orders || [], archDoneScan.orders || [], doneScan.orders, ordersScan.orders]) {
    for (const o of list) {
      if (byId.has(o.id) && byId.get(o.id).file !== o.file) {
        problems.push(`duplicate order number ${o.id} in ${byId.get(o.id).file} and ${o.file}`);
      }
      byId.set(o.id, o);
    }
  }

  // Detect cycles across all orders via DFS.
  const color = new Map(); // 0=unvisited, 1=visiting, 2=done
  const inCycle = new Set();
  const cycleStrings = new Set();
  const stack = [];

  function dfs(id) {
    color.set(id, 1);
    stack.push(id);
    const ord = byId.get(id);
    if (ord) {
      for (const dep of ord.after) {
        if (!byId.has(dep)) continue;
        const c = color.get(dep) || 0;
        if (c === 1) {
          const at = stack.indexOf(dep);
          const loop = stack.slice(at).concat(dep);
          for (const node of loop) inCycle.add(node);
          cycleStrings.add(loop.join(" -> "));
        } else if (c === 0) {
          dfs(dep);
        }
      }
    }
    stack.pop();
    color.set(id, 2);
  }

  for (const id of [...byId.keys()].sort()) {
    if ((color.get(id) || 0) === 0) dfs(id);
  }
  for (const cyc of [...cycleStrings].sort()) {
    problems.push(`cycle: ${cyc}`);
  }

  const waiting = ordersScan.orders.filter((o) => o.state === "waiting");
  const classified = waiting.map((o) => {
    const itemProblems = [];
    for (const bad of o.badAfter) {
      itemProblems.push(`order ${o.id} has invalid after value "${bad}"`);
    }
    let allDepsDone = true;
    for (const depId of o.after) {
      const dep = byId.get(depId);
      if (!dep) {
        itemProblems.push(`order ${o.id} waits for ${depId}, which does not exist`);
        allDepsDone = false;
      } else if (dep.state === "stopped") {
        itemProblems.push(`order ${o.id} waits for ${depId}, which is stopped`);
        allDepsDone = false;
      } else if (dep.state === "done") {
        if (!dep.looked || !dep.proof) {
          itemProblems.push(`order ${o.id} waits for ${depId}, which is marked done without looked and proof`);
          allDepsDone = false;
        }
      } else {
        allDepsDone = false;
      }
    }
    if (inCycle.has(o.id)) {
      allDepsDone = false;
    }
    for (const p of itemProblems) problems.push(p);
    const broken = itemProblems.length > 0 || inCycle.has(o.id);
    const status = broken ? "BROKEN" : allDepsDone ? "READY" : "BLOCKED";
    const rank = status === "READY" ? 0 : status === "BLOCKED" ? 1 : 2;
    return { ...o, status, rank };
  });

  classified.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank;
    if (a.day !== b.day) {
      if (!a.day) return 1;
      if (!b.day) return -1;
      return a.day < b.day ? -1 : 1;
    }
    return a.num - b.num;
  });

  return {
    ordersDirExists: ordersScan.exists,
    unreadable,
    classified,
    problems,
  };
}

function formatRow(o) {
  const dayStr = o.day || "none";
  const afterStr = o.after.length ? o.after.join(",") : "none";
  return `[${o.status}] ${o.id} | day:${dayStr} | for:${o.forWhom || "none"} | after:${afterStr} | ${o.title}`;
}

function cmdList(desk) {
  const data = loadAllOrders(desk);
  if (data.err) {
    console.log("Could not read " + data.err);
    return 2;
  }
  if (data.unreadable.length > 0) {
    for (const u of data.unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    return 2;
  }
  if (!data.ordersDirExists || data.classified.length === 0) {
    console.log("Nothing there: no waiting orders.");
    return 0;
  }
  const ready = data.classified.filter((o) => o.status === "READY").length;
  const blocked = data.classified.filter((o) => o.status === "BLOCKED").length;
  const broken = data.classified.filter((o) => o.status === "BROKEN").length;
  if (data.problems.length > 0) {
    console.log(`Queue has problems: ${data.classified.length} waiting (${ready} ready, ${blocked} blocked, ${broken} broken).`);
    for (const o of data.classified) console.log(formatRow(o));
    for (const p of data.problems) console.log("Problem: " + p);
    return 1;
  }
  console.log(`All well: ${data.classified.length} waiting (${ready} ready, ${blocked} blocked).`);
  for (const o of data.classified) console.log(formatRow(o));
  return 0;
}

function cmdNext(desk, opts) {
  const data = loadAllOrders(desk);
  if (data.err) {
    console.log("Could not read " + data.err);
    return 2;
  }
  if (data.unreadable.length > 0) {
    for (const u of data.unreadable) console.log(`Could not read ${u.file}: ${u.err}`);
    return 2;
  }
  const nextOrder = data.classified.find((o) => o.status === "READY");
  if (!nextOrder) {
    for (const p of data.problems) console.log("Problem: " + p);
    if (data.problems.length > 0) {
      console.log("Queue has problems: no order is ready to start.");
      return 1;
    }
    console.log("Nothing there: no order is ready to start.");
    return 0;
  }

  const gateScript = path.join(__dirname, "gate.cjs");
  if (!fs.existsSync(gateScript)) {
    console.log("Could not read gate.cjs beside queue.cjs.");
    return 2;
  }
  const gateArgs = [gateScript, "--desk", desk];
  if (opts["sample-ms"]) gateArgs.push("--sample-ms", String(opts["sample-ms"]));
  if (opts.now) gateArgs.push("--now", String(opts.now));

  const gateOut = spawnSync(process.execPath, gateArgs, { encoding: "utf8" });
  if (gateOut.error) {
    console.log("Could not read gate.cjs result: " + gateOut.error.message);
    return 2;
  }
  const gateLine = (gateOut.stdout || gateOut.stderr || "").trim().split(/\r?\n/)[0] || "no output";
  for (const p of data.problems) console.log("Problem: " + p);

  if (gateOut.status === 0) {
    console.log(`All well: next is ${nextOrder.id} (${nextOrder.file}) | day:${nextOrder.day || "none"} | for:${nextOrder.forWhom || "none"} | ${nextOrder.title}`);
    console.log("Gate: " + gateLine);
    return 0;
  }
  if (gateOut.status === 1) {
    console.log(`Gate no: cannot start ${nextOrder.id} now (${gateLine}).`);
    return 1;
  }
  console.log(`Could not read / gate unknown: cannot start ${nextOrder.id} (${gateLine}).`);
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
  const deskRes = resolveDesk(opts.desk);
  if (deskRes.err) {
    console.log("Could not read desk: " + deskRes.err);
    process.exit(2);
  }
  const cmd = pos[0] || "list";
  if (cmd === "list") process.exit(cmdList(deskRes.desk));
  if (cmd === "next") process.exit(cmdNext(deskRes.desk, opts));
  console.log("Unknown command: " + cmd + ". Use --help.");
  process.exit(1);
}

main();
