// The desk program. It does the things that should not be done by hand: orders,
// rulings, the log and the handover cards. The files follow ../../system/FORMS.md.
// It works in the folder it is started from, or in --desk FOLDER.
const fs = require("fs");
const path = require("path");

const HELP = `desk.cjs keeps the desk files: orders, rulings, the log and handover cards.
Commands: new order, out, back, looked, stop, decide, log, status, folders, sit, card, card read, card taken
Long text comes from a file (--text-file, --words-file ...), or from standard input with "-".
It never sends anything, never deletes your words, never says done without what you looked at.
Ends with 0 when well, 1 when the answer is no, 2 when it could not look. --desk FOLDER picks the desk.`;

const FOLDERS = ["orders", "done", "letters", "rulings", "waiting-for-you", "memory", "state",
  "handover", "managers", "reports", "tools", "archive"];
const KINDS = ["word", "order", "out", "back", "done", "stopped", "waits", "answered", "letter",
  "handover", "gate", "note"];
const OPEN = ["waiting", "out", "back"];
const RULINGS_HEAD = "# Rulings\n\nYour words, word for word, with the time. Beside them, what we took them to mean.\n\n" +
  "| Time | Said, word for word | Our reading (not their words) |\n| --- | --- | --- |\n";

class Stop extends Error {
  constructor(message, code) { super(message); this.code_ = code || 1; }
}
const refuse = (m) => { throw new Stop(m, 1); };

// ---------- time ----------
const two = (n) => String(n).padStart(2, "0");
const day = (d) => d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate());
function now() {
  const d = new Date();
  const off = -d.getTimezoneOffset();
  return day(d) + "T" + two(d.getHours()) + ":" + two(d.getMinutes()) + ":" + two(d.getSeconds()) +
    (off < 0 ? "-" : "+") + two(Math.floor(Math.abs(off) / 60)) + ":" + two(Math.abs(off) % 60);
}
// "2:14 PM", or "March 4, 2:14 PM" when it was not today.
function clock(iso) {
  const d = new Date(iso);
  if (!iso || isNaN(d)) return "an unknown time";
  const t = d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" }).replace(/\u202f/g, " ");
  return day(d) === day(new Date()) ? t : d.toLocaleDateString("en-US", { month: "long", day: "numeric" }) + ", " + t;
}

// ---------- files ----------
let desk = process.cwd();
const at = (...p) => path.join(desk, ...p);
const read = (file) => fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
function readIf(file) {
  try { return read(file); } catch (e) { if (e.code === "ENOENT") return null; throw e; }
}
// A new file beside the old one, then a rename. Never half a file.
function write(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp-" + process.pid;
  fs.writeFileSync(tmp, text);
  fs.renameSync(tmp, file);
}
function names(dir) {
  try { return fs.readdirSync(at(dir)).sort(); } catch (e) { if (e.code === "ENOENT") return []; throw e; }
}
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

// One change at a time, so two sessions never write over each other.
function locked(work) {
  const lock = at("state", "desk.lock");
  fs.mkdirSync(at("state"), { recursive: true });
  for (let tries = 0; ; tries++) {
    try { fs.mkdirSync(lock); break; } catch (e) {
      if (e.code !== "EEXIST") throw e;
      let age = 0;
      try { age = Date.now() - fs.statSync(lock).mtimeMs; } catch { continue; }
      // A change takes a moment. A lock five minutes old was left by a program that died.
      if (age > 300000) {
        const dead = lock + "-old-" + process.pid;
        try { fs.renameSync(lock, dead); fs.rmdirSync(dead); } catch { /* somebody else took it away */ }
      } else if (tries > 400) throw new Stop("BUSY: another change holds state/desk.lock. Try again in a moment.", 2);
      else sleep(25);
    }
  }
  try { return work(); } finally { fs.rmdirSync(lock); }
}

function log(kind, id, words) {
  fs.mkdirSync(at("state"), { recursive: true });
  fs.appendFileSync(at("state", "LOG.md"), now() + " | " + kind + " | " + (id || "-") + " | " + oneLine(words) + "\n");
}
const oneLine = (s) => String(s == null ? "" : s).replace(/\s*[\r\n\u2028\u2029]+\s*/g, " ").trim();

// ---------- heads ----------
function parse(text) {
  const lines = text.split("\n");
  if (lines[0] !== "---") throw new Error("it has no head (the first line is not ---)");
  const end = lines.indexOf("---", 1);
  if (end < 0) throw new Error("the head is never closed with ---");
  const head = lines.slice(1, end).filter((l) => l !== "").map((l) => {
    const m = /^([^:\s][^:]*):(?: (.*))?$/.exec(l);
    if (!m) throw new Error("the head line \"" + l + "\" is not name: value");
    return [m[1], m[2] || ""];
  });
  return { head, body: lines.slice(end + 1).join("\n") };
}
const get = (doc, k) => (doc.head.find((h) => h[0] === k) || [k, ""])[1];
function set(doc, k, v) {
  const h = doc.head.find((x) => x[0] === k);
  if (h) h[1] = oneLine(v); else doc.head.push([k, oneLine(v)]);
}
const render = (doc) => "---\n" + doc.head.map((h) => h[0] + ": " + h[1]).join("\n") + "\n---\n" + doc.body;
// The text under one "## name" heading.
function section(body, name) {
  const m = new RegExp("(?:^|\\n)## " + name + "(?=\\n|$)([\\s\\S]*?)(?=\\n## |$)").exec(body);
  return m ? m[1].trim() : "";
}
// Text from somebody else must not start a heading of ours.
const tame = (text) => text.replace(/^(##? )/gm, "\\$1");

// ---------- numbers ----------
function numbersUnder(dir) {
  let all = [];
  let entries = [];
  try { entries = fs.readdirSync(at(dir), { withFileTypes: true }); } catch (e) { if (e.code !== "ENOENT") throw e; }
  for (const e of entries) {
    if (e.isDirectory()) all = all.concat(numbersUnder(path.join(dir, e.name)));
    else if (/^\d{4}[-.]/.test(e.name) && !/^(19|20)\d\d-(0[1-9]|1[0-2])[-.]/.test(e.name)) all.push(Number(e.name.slice(0, 4)));
  }
  return all;
}
const slug = (s) => s.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
  .replace(/[^a-z0-9]+/g, "-").slice(0, 40).replace(/^-+|-+$/g, "") || "note";
// Takes the next free number and makes the file in a way that fails when it exists.
function numbered(dir, dirs, name, textFor) {
  fs.mkdirSync(at(dir), { recursive: true });
  let n = Math.max(0, ...dirs.flatMap(numbersUnder)) + 1;
  for (; ; n++) {
    const id = String(n).padStart(4, "0");
    try {
      fs.writeFileSync(at(dir, id + "-" + name + ".md"), textFor(id), { flag: "wx" });
      return id;
    } catch (e) { if (e.code !== "EEXIST") throw e; }
  }
}

// ---------- orders and cards ----------
function load(dir, states) {
  const good = [], bad = [];
  for (const name of names(dir)) {
    if (name.startsWith(".") || name === "README.md" || !name.endsWith(".md")) continue;
    if (!/^\d{4}-.*\.md$/.test(name)) { bad.push({ id: "", where: dir + "/" + name, why: "the name does not begin with a number like 0007-" }); continue; }
    const file = at(dir, name);
    try {
      const doc = parse(read(file));
      if (get(doc, "id") !== name.slice(0, 4)) throw new Error("the id in the head is not the number of the file");
      if (!states.includes(get(doc, "state"))) throw new Error("the state \"" + get(doc, "state") + "\" is not one I know");
      good.push({ ...doc, id: name.slice(0, 4), file, name, dir });
    } catch (e) { bad.push({ id: name.slice(0, 4), where: dir + "/" + name, why: e.message }); }
  }
  return { good, bad };
}
const ORDER_STATES = [...OPEN, "done", "stopped"];
function orders() {
  const a = load("orders", ORDER_STATES), b = load("done", ORDER_STATES);
  return { good: [...a.good, ...b.good], bad: [...a.bad, ...b.bad] };
}
function number(value) {
  if (!/^\d{1,4}$/.test(value || "")) refuse("Say the number, for example 0001.");
  return value.padStart(4, "0");
}
function find(list, id, what) {
  const bad = list.bad.find((b) => b.id === id);
  if (bad) refuse("UNREADABLE: " + bad.where + ": " + bad.why + ". I leave it as it is.");
  const hits = list.good.filter((o) => o.id === id);
  if (!hits.length) refuse("There is no " + what + " " + id + ".");
  if (hits.length > 1) refuse("There are two files with the number " + id + ". Mend that by hand first.");
  return hits[0];
}
const order = (value) => find(orders(), number(value), "order");
const save = (doc) => write(doc.file, render(doc));
// A finished order moves to done/. A stop between the two steps is mended by asking again.
function toDone(o) {
  if (o.dir !== "orders") return;
  fs.mkdirSync(at("done"), { recursive: true });
  fs.renameSync(o.file, at("done", o.name));
}

function newOrder(opt) {
  const title = oneLine(opt.title);
  if (!title) refuse("An order needs --title.");
  const text = longText(opt, "text").trim();
  if (!text) refuse("An order needs its text: --text-file FILE, or --text-file - and the text on standard input.");
  const who = opt.for || "helper";
  if (who !== "helper" && who !== "reader" && !fs.existsSync(at("managers", who + ".md")))
    refuse("--for is helper, reader, or the name of a file in managers/.");
  if (opt.day && !/^\d{4}-\d\d-\d\d$/.test(opt.day)) refuse("--day is a day like 2030-03-04.");
  const all = orders();
  const after = (opt.after || "").split(",").filter(Boolean).map((v) => number(v.trim()));
  for (const id of after) find(all, id, "order");
  const same = all.good.find((o) => OPEN.includes(get(o, "state")) && get(o, "title") === title);
  if (same && !opt.again) refuse("Order " + same.id + " is open with this very title. Look at it first. A second one needs --again.");
  const head = (id) => [["id", id], ["title", title], ["for", who], ["by", "orchestrator"], ["state", "waiting"],
    ["after", after.join(",")], ["created", now()], ["out", ""], ["back", ""], ["looked", ""],
    ["package", oneLine(opt.package)], ["day", opt.day || ""], ["word", oneLine(opt.word)], ["proof", ""]];
  const id = numbered("orders", ["orders", "done", "archive"], slug(title),
    (n) => render({ head: head(n), body: "\n" + tame(text) + "\n" }));
  log("order", id, title);
  console.log("Order " + id + " is written and waits: " + title);
}

function goOut(value) {
  const o = order(value);
  if (get(o, "state") === "out") return console.log("Nothing changed: " + o.id + " has been out since " + clock(get(o, "out")) + ".");
  if (get(o, "state") !== "waiting") refuse("Order " + o.id + " is " + get(o, "state") + ". Only a waiting order goes out.");
  const all = orders();
  for (const id of get(o, "after").split(",").filter(Boolean))
    if (get(find(all, id, "order"), "state") !== "done") refuse("Order " + o.id + " comes after " + id + ", which is not done. If " + id + " was stopped, stop this one too and write it anew.");
  set(o, "state", "out"); set(o, "out", now()); save(o);
  log("out", o.id, get(o, "title"));
  console.log("Order " + o.id + " is out. Start the helper with this text:");
  console.log("Read " + o.file + " and do it. You are a helper, not the orchestrator.");
}

function cameBack(value, opt) {
  const o = order(value);
  const answer = tame(longText(opt, "answer").trim());
  if (!answer) refuse("Give the answer of the helper: --answer-file FILE, or --answer-file - and the text on standard input.");
  if (get(o, "state") === "back" && section(o.body, "Answer") === answer) return console.log("Nothing changed: " + o.id + " already came back with this answer.");
  if (get(o, "state") !== "out") refuse("Order " + o.id + " is " + get(o, "state") + ". Only an order that is out can come back.");
  o.body = o.body.replace(/\n*$/, "\n") + "\n## Answer\n\n" + answer + "\n";
  set(o, "state", "back"); set(o, "back", now()); save(o);
  log("back", o.id, get(o, "title"));
  console.log("Order " + o.id + " is back. It is not done: open the thing itself, then run: looked " + o.id + " --proof \"what you opened and saw\"");
}

function looked(value, opt) {
  const o = order(value);
  if (get(o, "state") === "done") { toDone(o); return console.log("Nothing changed: " + o.id + " is done already."); }
  if (get(o, "state") !== "back") refuse("Order " + o.id + " is " + get(o, "state") + ". Done needs an answer that is back and something you looked at.");
  const proof = oneLine(longText(opt, "proof"));
  if (proof.length < 15 || proof.split(" ").length < 3) refuse("NOT DONE. --proof is one line that says what you yourself opened, viewed or counted.");
  if (oneLine(section(o.body, "Answer")).includes(proof)) refuse("NOT DONE. Those are the helper's words. Say what you yourself opened and saw.");
  o.body = o.body.replace(/\n*$/, "\n") + "\n## Looked at\n\n" + proof + "\n";
  set(o, "state", "done"); set(o, "looked", now()); set(o, "proof", proof); save(o);
  toDone(o);
  log("done", o.id, proof);
  console.log("Order " + o.id + " is done: " + get(o, "title"));
}

function stopOrder(value, opt) {
  const o = order(value);
  if (get(o, "state") === "stopped") { toDone(o); return console.log("Nothing changed: " + o.id + " is stopped already."); }
  if (!OPEN.includes(get(o, "state"))) refuse("Order " + o.id + " is " + get(o, "state") + ". It stays as it is.");
  const why = oneLine(longText(opt, "why"));
  if (!why) refuse("Say why: --why \"...\"");
  o.body = o.body.replace(/\n*$/, "\n") + "\n## Looked at\n\nStopped: " + why + "\n";
  set(o, "state", "stopped"); save(o);
  toDone(o);
  log("stopped", o.id, why);
  console.log("Order " + o.id + " is stopped.");
}

// ---------- rulings ----------
const cell = (s) => s.replace(/\|/g, "\\|").replace(/\n/g, "<br>");
// The rows of the table, and where a new row goes.
function rulings() {
  const text = readIf(at("RULINGS.md"));
  if (text === null) return { text: null, rows: [] };
  const lines = text.split("\n");
  const rule = lines.findIndex((l) => /^\|\s*:?-{3,}/.test(l));
  if (rule < 0) return { text, lines, rows: [], broken: "it has no table (no line | --- | --- | --- |)" };
  const rows = [], odd = [];
  for (let i = rule + 1; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!/(?<!\\)\|/.test(line)) continue;
    const c = line.split(/(?<!\\)\|/).slice(1, -1).map((x) => x.trim());
    if (/^\|?\s*Example/.test(line)) continue;
    if (line.startsWith("|") && line.endsWith("|") && c.length === 3) rows.push({ i, time: c[0], words: c[1], reading: c[2] });
    else odd.push(i + 1);
  }
  return { text, lines, rule, rows, odd };
}
function decide(value, opt) {
  const file = at("RULINGS.md");
  if (value !== undefined && (opt.words || opt["words-file"])) refuse("Give the words once.");
  const said = value !== undefined ? value : longText(opt, "words").replace(/\r\n/g, "\n").replace(/^\n+|\n+$/g, "");
  const reading = longText(opt, "reading").trim();
  let r = rulings();
  if (r.broken) refuse("UNREADABLE: RULINGS.md: " + r.broken + ". I leave it as it is.");
  const words = said.trim() ? "\"" + cell(said) + "\"" : "";
  const named = opt.at && r.rows.find((x) => x.time === opt.at);
  if (named) {
    if (words && words !== named.words) refuse("REFUSED: the ruling of " + opt.at + " stands: " + named.words + ". A new word is a new ruling. Run decide without --at.");
    if (!reading || cell(reading) === named.reading) return console.log("Nothing changed: the ruling of " + opt.at + " stands.");
    r.lines[named.i] = "| " + named.time + " | " + named.words + " | " + cell(reading) + " |";
    write(file, r.lines.join("\n"));
    log("word", opt.at, "our reading changed: " + reading);
    return console.log("The words of " + opt.at + " stand. Our reading of them is changed.");
  }
  if (!words) refuse("Give the person's words, word for word: decide --words-file - and the words on standard input.");
  if (!reading) refuse("Give our reading of the words: --reading \"...\"");
  if (opt.at && !/^\d{4}-\d\d-\d\d \d\d:\d\d[a-z]?$/.test(opt.at)) refuse("--at is a time like 2030-03-04 09:05.");
  const d = new Date();
  const minute = opt.at || day(d) + " " + two(d.getHours()) + ":" + two(d.getMinutes());
  const top = r.rows[0];
  if (!opt.at && top && top.words === words && top.reading === cell(reading) && top.time.startsWith(minute))
    return console.log("Nothing changed: these words are written already, at " + top.time + ".");
  let name = minute;
  for (let c = 98; r.rows.some((x) => x.time === name); c++) name = minute + String.fromCharCode(c);
  if (r.text === null) { write(file, RULINGS_HEAD); r = rulings(); }
  r.lines.splice(r.rule + 1, 0, "| " + name + " | " + words + " | " + cell(reading) + " |");
  write(file, r.lines.join("\n"));
  log("word", name, said);
  console.log("Written down at " + name + ": " + words);
}

// ---------- who sits at the desk ----------
const me = () => process.env.CLAUDE_CODE_SESSION_ID || "";
const short = (id) => id.slice(0, 8);
// state/desk.json is this program's own file: who wrote here, and who read which card.
function deskState() {
  const empty = { sessions: {}, readers: {} };
  try {
    const got = { ...empty, ...JSON.parse(readIf(at("state", "desk.json")) || "{}") };
    for (const k of Object.keys(empty))
      if (!got[k] || typeof got[k] !== "object") throw new Error("\"" + k + "\" is not a list");
    return got;
  } catch (e) { return { ...empty, broken: e.message }; }
}
const sitting = () => deskState().sessions;
function keepState(change) {
  const { broken, ...state } = deskState();
  if (broken) console.log("UNREADABLE: state/desk.json was damaged and is written anew. A second session may have gone unnoticed: ask the person.");
  write(at("state", "desk.json"), JSON.stringify({ ...state, ...change }, null, 2) + "\n");
}
const seated = (sessions) => keepState({ sessions });
function otherSessions(all) {
  return Object.keys(all).filter((id) => id !== me()).map((id) => "session " + short(id) + " (last change " + clock(all[id].seen) + ")");
}
// Every change notes which session made it, so that two orchestrators are noticed.
function note() {
  if (!me()) return;
  const all = sitting();
  all[me()] = { seen: now() };
  seated(all);
  const others = otherSessions(all);
  if (others.length) console.log("TWO SESSIONS write to this desk: also " + others.join(", ") +
    ". Only one may be the orchestrator. Say this to the person. During a handover it is expected, until card taken.");
}
function sit(opt) {
  if (!me()) return console.log("I cannot tell which session this is, so I cannot notice a second one.");
  if (opt.alone) { seated({}); log("note", "-", "the person says the other session is gone"); }
  const before = otherSessions(sitting());
  note();
  if (!before.length) console.log("This session sits at the desk.");
}

// ---------- cards ----------
const CARD_PARTS = ["Now", "Limits", "On hold and why", "Promised"];
const cards = () => load("handover", ["waiting", "read", "taken"]);
// Every order that is open, or may be: one that cannot be read counts too.
function openOrders() {
  const all = orders();
  return [...all.good.filter((o) => OPEN.includes(get(o, "state"))).map((o) => ({ id: o.id, line: o.id + " " + get(o, "state") + ": " + get(o, "title") })),
    ...all.bad.map((b) => ({ id: b.id || b.where, line: (b.id || b.where) + " UNREADABLE: " + b.where + ": " + b.why }))];
}
const card = (value) => find(cards(), number(value), "card");
const newest = (list) => list.good[list.good.length - 1];

function writeCard(opt) {
  const text = longText(opt, "text").trim() + "\n";
  const headings = text.split("\n").filter((l) => l.startsWith("## ")).map((l) => l.slice(3));
  const extra = headings.filter((h, i) => !CARD_PARTS.includes(h) || headings.indexOf(h) !== i);
  if (extra.length || !text.startsWith("## "))
    refuse("NO CARD. It would lose " + (extra.length ? "what stands under: " + extra.join(", ") : "what stands before the first heading") +
      ". The card has each of these headings once and no other: " + CARD_PARTS.join(", ") + ". The program writes Open orders and Read back itself.");
  for (const part of CARD_PARTS)
    if (!section(text, part)) refuse("The card needs the heading \"## " + part + "\" with something under it. Write \"nothing\" if there is nothing.");
  const open = openOrders().map((o) => "- " + o.line).join("\n") || "nothing";
  const body = "\n" + CARD_PARTS.map((p) => "## " + p + "\n\n" + tame(section(text, p)) + "\n").join("\n") +
    "\n## Open orders\n\n" + open + "\n\n## Read back\n\n";
  const last = newest(cards());
  if (last && get(last, "state") === "waiting" && last.body === body) return console.log("Nothing changed: card " + last.id + " says this already.");
  const head = (id) => render({ head: [["id", id], ["from", oneLine(opt.from) || (me() ? "session " + short(me()) : "orchestrator")],
    ["to", "next session"], ["time", now()], ["state", "waiting"], ["read", ""], ["taken", ""]], body });
  const id = numbered("handover", ["handover", "archive"], slug(opt.name || "handover"), head);
  log("handover", id, "card written");
  console.log("Card " + id + " is written. Ask the person to open a second session in this folder and type /desk-begin. Do not end yet.");
}

function readCard(value, opt) {
  const c = card(value);
  const last = newest(cards());
  const unread = cards().bad.find((b) => b.id > c.id);
  if (unread) refuse("UNREADABLE: " + unread.where + " is newer: " + unread.why + ". Mend it first.");
  if (last.id !== c.id) refuse("Card " + last.id + " is newer. Read that one.");
  const back = tame(longText(opt, "text").trim());
  if (get(c, "state") === "read" && section(c.body, "Read back") === back) return console.log("Nothing changed: card " + c.id + " holds this read back.");
  if (get(c, "state") === "taken") refuse("Card " + c.id + " was taken already, " + clock(get(c, "taken")) + ". Begin from the files.");
  const missing = ["Next step:", "Open orders:", "Limits:", "Waits for you:"].filter((l) => !new RegExp("^" + l + " *\\S", "m").test(back));
  if (missing.length) refuse("The read back is your own words, with these lines filled in: " + missing.join(" "));
  const unnamed = openOrders().filter((o) => !back.includes(o.id)).map((o) => o.id);
  if (unnamed.length) refuse("The files have open orders that the read back does not name: " + unnamed.join(", ") + ".");
  c.body = c.body.replace(/## Read back\n[\s\S]*$/, () => "## Read back\n\n" + back + "\n");
  set(c, "state", "read"); set(c, "read", now()); save(c);
  keepState({ readers: { ...deskState().readers, [c.id]: me() } });
  log("handover", c.id, "card read back");
  console.log("Card " + c.id + " is read. Now the old session compares the read back with the files and runs: card taken " + c.id);
}

function takeCard(value, opt) {
  const c = card(value);
  if (get(c, "state") === "taken") return console.log("Nothing changed: card " + c.id + " was taken " + clock(get(c, "taken")) + ".");
  const back = section(c.body, "Read back");
  if (get(c, "state") !== "read" || !back) refuse("Card " + c.id + " has not been read back. The new session does that first.");
  const reader = deskState().readers[c.id] || "";
  if (me() && reader === me() && !opt["old-gone"])
    refuse("The session that read a card does not mark it taken. The old one does. If the old session is gone, say so to the person and add --old-gone.");
  const unnamed = openOrders().filter((o) => !back.includes(o.id)).map((o) => o.id);
  if (unnamed.length) refuse("Not yet: the read back does not name " + unnamed.join(", ") + ". The new session reads back again.");
  set(c, "state", "taken"); set(c, "taken", now()); save(c);
  const all = sitting();
  // The old session leaves the desk. The one that read the card stays.
  for (const id of Object.keys(all)) if (id !== reader) delete all[id];
  if (reader) all[reader] = all[reader] || { seen: now() };
  seated(all);
  log("handover", c.id, "card taken");
  console.log("Card " + c.id + " is taken." + (opt["old-gone"] ? "" : " This session ends now: say goodbye and write nothing more on the desk."));
}

// ---------- status ----------
function decisions() {
  return (readIf(at("DECISIONS.md")) || "").split(/^## /m).slice(1).map((block) => {
    const line = (k) => (new RegExp("^- " + k + ": *(.*)$", "m").exec(block) || [])[1] || "";
    return { item: block.split("\n")[0].trim(), question: line("Question"), pick: line("I would pick"), minutes: line("Minutes"), day: line("Day") };
  }).filter((d) => d.item && !d.item.startsWith("Example"));
}
// A question without a heading of its own would be missed, and "nothing waits" would be untrue.
function looseLines() {
  const parts = (readIf(at("DECISIONS.md")) || "").split(/^## /m);
  const above = parts[0].split(/\r?\n/).filter((l) => /^\s*([-*]|\d+[.)])\s+\S/.test(l) || /^\s*[-*]Question:/i.test(l) || /\?\s*$/.test(l)).length;
  const second = parts.slice(1).map((p) => (p.match(/^\s*[-*] *Question:/gim) || []).length).reduce((n, q) => n + Math.max(0, q - 1), 0);
  return above + second;
}
function status() {
  if (!["KEEP.md", "RULINGS.md", "DECISIONS.md", "orders", "done", "handover"].some((n) => fs.existsSync(at(n)))) {
    console.log("NOTHING THERE: this folder is not a desk yet.");
    return 0;
  }
  const bad = [];
  const attempt = (what, work, empty) => {
    try { return work(); } catch (e) { bad.push({ where: what, why: e.message }); return empty; }
  };
  const wait = attempt("DECISIONS.md", decisions, []);
  const above = attempt("DECISIONS.md", looseLines, 0);
  if (above) bad.push({ where: "DECISIONS.md", why: above + " line(s) without a \"## \" heading of their own are not counted here. Give each question its own item, in the form the head of the file names." });
  const unsure = bad.length > 0;
  const list = attempt("orders/", orders, { good: [], bad: [] });
  const pile = attempt("handover/", cards, { good: [], bad: [] });
  const r = attempt("RULINGS.md", rulings, { rows: [] });
  if (r.broken) bad.push({ where: "RULINGS.md", why: r.broken });
  if (r.odd && r.odd.length) bad.push({ where: "RULINGS.md", why: "line " + r.odd.join(", ") + " is not a row of three cells" });
  bad.push(...list.bad, ...pile.bad);
  const state = deskState();
  if (state.broken) bad.push({ where: "state/desk.json", why: state.broken });
  const all = state.sessions;
  const two_ = Object.keys(all).length > 1;
  if (two_) console.log("TWO SESSIONS have written to this desk: " + Object.keys(all).map((id) => short(id) + " (" + clock(all[id].seen) + ")").join(", ") + ". Only one may lead.\n");

  console.log("WAITING FOR YOU: " + (unsure ? (wait.length ? wait.length + ", and perhaps more" : "not known") + ", see UNREADABLE below" : wait.length || "nothing"));
  for (const d of wait) {
    const extra = [d.day && "by " + d.day, d.minutes && d.minutes + " min", d.pick && "I would pick: " + d.pick].filter(Boolean);
    console.log("  " + (d.question || d.item) + (extra.length ? " (" + extra.join(", ") + ")" : ""));
  }
  const open = list.good.filter((o) => OPEN.includes(get(o, "state")));
  console.log("OPEN ORDERS: " + (open.length || "none"));
  const show = (state, say) => open.filter((o) => get(o, "state") === state)
    .forEach((o) => console.log("  " + o.id + " " + say(o) + ": " + get(o, "title")));
  show("back", () => "is back, look at it");
  show("out", (o) => "has been out since " + clock(get(o, "out")));
  show("waiting", (o) => "waits" + (get(o, "after") ? " for " + get(o, "after") : ""));
  const stuck = list.good.filter((o) => o.dir === "orders" && !OPEN.includes(get(o, "state")));
  for (const o of stuck) console.log("  " + o.id + " is " + get(o, "state") + " but still in orders/: run looked or stop once more");
  const last = newest(pile);
  if (last && get(last, "state") === "waiting") console.log("CARD " + last.id + " waits for the next session: type /desk-begin there.");
  if (last && get(last, "state") === "read") console.log("CARD " + last.id + " is read back: the old session compares and runs card taken " + last.id + ".");
  const keep = attempt("KEEP.md", () => readIf(at("KEEP.md")), null);
  const missing = ["KEEP.md", "RULINGS.md", "DECISIONS.md"].filter((n) => !fs.existsSync(at(n)));
  for (const n of missing) console.log("There is no " + n + ".");
  if (keep !== null && keep.length > 2700) console.log("KEEP.md is over 2,700 characters. Trim it.");
  const words = r.rows.length;
  console.log("RULINGS: " + words + (words ? ", the newest at " + r.rows[0].time : ""));
  for (const b of bad) console.log("UNREADABLE: " + b.where + ": " + b.why);
  if (!wait.length && !open.length && !stuck.length && !bad.length && !two_ && !missing.length) console.log("All well: nothing waits and nothing is out.");
  return bad.length || two_ ? 1 : 0;
}

// ---------- the command line ----------
const FLAGS = ["again", "alone", "old-gone", "help"];
const VALUES = ["title", "for", "after", "day", "package", "word", "text", "answer", "proof", "why", "words", "reading", "at", "from", "name", "desk"];
const FILES = ["text", "answer", "proof", "why", "words", "reading"].map((v) => v + "-file");
// How many plain words a command takes, its own name included.
const PLAIN = { new: 2, out: 2, back: 2, looked: 2, stop: 2, decide: 2, status: 1, folders: 1, sit: 1, card: 3, handover: 3 };
function options(argv) {
  const opt = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") { rest.push(...argv.slice(i + 1)); break; }
    if (!a.startsWith("--")) { rest.push(a); continue; }
    const k = a.slice(2);
    if (FLAGS.includes(k)) opt[k] = true;
    else if (![...VALUES, ...FILES].includes(k)) refuse("I do not know " + a + ". Nothing is done. Try --help.");
    else if (i + 1 >= argv.length) refuse(a + " needs a value.");
    else opt[k] = argv[++i];
  }
  return { opt, rest };
}
// --name "text", or --name-file FILE, where FILE "-" is standard input.
function longText(opt, name) {
  const file = opt[name + "-file"];
  if (file === undefined) return opt[name] || "";
  try { return read(file === "-" ? 0 : path.resolve(file)); }
  catch (e) { throw new Stop("I could not read " + file + ": " + e.message, 2); }
}

function main(argv) {
  const { opt, rest } = options(argv);
  if (opt.help || !rest.length) { console.log(HELP); return 0; }
  if (opt.desk) desk = path.resolve(opt.desk);
  if (!fs.existsSync(desk) || !fs.statSync(desk).isDirectory()) throw new Stop("COULD NOT LOOK: there is no folder " + desk, 2);
  let [cmd, a, b] = rest;
  const card_ = cmd === "card" || cmd === "handover";
  if (rest.length > (card_ && a !== "read" && a !== "taken" ? 1 : PLAIN[cmd] || rest.length))
    refuse("Nothing is done: I would pass over \"" + rest.slice(card_ ? 1 : PLAIN[cmd]).join(" ") + "\". Long text goes in quotes or in a file.");
  if (cmd === "status") return status();
  if (cmd === "new") { if (a !== "order") refuse("Say: new order --title \"...\" --text-file -"); }
  const change = {
    new: () => newOrder(opt),
    out: () => goOut(a),
    back: () => cameBack(a, opt),
    looked: () => looked(a, opt),
    stop: () => stopOrder(a, opt),
    decide: () => decide(a, opt),
    log: () => {
      if (!KINDS.includes(a)) refuse("The kind is one of: " + KINDS.join(", "));
      const words = rest.slice(3).join(" ") || longText(opt, "words");
      if (!words.trim()) refuse("Say: log KIND NUMBER-OR-NAME \"words\"");
      log(a, b, words);
      console.log("Logged.");
    },
    folders: () => {
      const made = FOLDERS.filter((f) => !fs.existsSync(at(f)));
      for (const f of made) fs.mkdirSync(at(f), { recursive: true });
      console.log(made.length ? "Made: " + made.join(", ") : "All folders are there.");
    },
    sit: () => sit(opt),
    card: () => a === "read" ? readCard(b, opt) : a === "taken" ? takeCard(b, opt) : writeCard(opt),
  };
  change.handover = change.card;
  if (!Object.prototype.hasOwnProperty.call(change, cmd)) refuse("I do not know \"" + cmd + "\". Try --help.");
  locked(() => {
    change[cmd]();
    // state/draft.txt has done its work: gone, so that an old text is never taken for a new one.
    for (const f of FILES) if (opt[f] && opt[f] !== "-" && path.resolve(opt[f]) === at("state", "draft.txt")) fs.rmSync(path.resolve(opt[f]), { force: true });
    if (cmd !== "sit" && !(cmd === "card" && a === "taken")) note();
  });
  return 0;
}

try {
  process.exitCode = main(process.argv.slice(2));
} catch (e) {
  if (e instanceof Stop) { console.log(e.message); process.exitCode = e.code_; }
  else { console.log("COULD NOT DO IT: " + e.message); process.exitCode = 2; }
}
