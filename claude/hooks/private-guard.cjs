// Refuses a tool call that goes into a private folder. The list is
// private-folders.txt, one folder up from this file. Exit 2 means refused.
// It is a second wall. README.md says what it cannot stop.
const fs = require("fs");
const os = require("os");
const path = require("path");

const project = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, "..", "..");

function refuse(why) {
  process.stderr.write("DENIED by the private folder guard: " + why +
    "\nDo not try another tool or spelling. Tell the person and go on.\n");
  process.exit(2);
}

// One way of writing a path, so that two can be compared. Upper and lower case
// count as the same, because they do on most Macs and on Windows.
// Letters with accents can be stored two ways. Both count as the same.
const flat = (p) => p.normalize("NFC").split("\\").join("/").toLowerCase().replace(/(?!^)\/+$/, "");

function expand(p, cwd) {
  const home = os.homedir();
  let out = p.replace(/\$\{HOME\}|\$HOME(?!\w)|\$env:USERPROFILE|%USERPROFILE%/gi, () => home)
    .replace(/\$\{PWD\}|\$PWD(?!\w)|^~\+(?=[\\/]|$)/g, () => cwd);
  if (out === "~" || out.startsWith("~" + "/") || out.startsWith("~\\")) out = home + out.slice(1);
  if (process.platform === "win32") out = out.replace(/^\/([a-z])\//i, "$1:/");
  return out;
}

// Walks the path one part at a time, so ".." after a link goes where the
// computer would really go.
function followLinks(cwd, p) {
  const full = path.isAbsolute(p) ? p : cwd + path.sep + p;
  const root = path.parse(full).root;
  let now = root;
  const missing = [];   // the parts below the last folder that is there
  for (const part of full.slice(root.length).split(/[\\/]+/)) {
    if (part === "" || part === ".") continue;
    if (part === "..") { if (missing.length) missing.pop(); else now = path.dirname(now); continue; }
    if (missing.length) { missing.push(part); continue; }
    try { now = fs.realpathSync(path.join(now, part)); } catch { missing.push(part); /* not there yet */ }
  }
  return path.join(now, missing.join(path.sep));
}

// Both the path as written and the place it leads to.
const forms = (p, cwd) => [flat(path.resolve(cwd, expand(p, cwd))), flat(followLinks(cwd, expand(p, cwd)))];

function readList() {
  const lines = fs.readFileSync(path.join(__dirname, "..", "private-folders.txt"), "utf8").split(/\r?\n/);
  return lines.map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((line) => {
    // A line with quotes, * or ? would be taken letter for letter and protect nothing.
    if (/^["']|["']$|[*?]/.test(line)) throw new Error("the list line " + line + " is not a plain folder path. Mend it by hand");
    return { line, places: forms(line, project) };
  });
}

const within = (child, parent) => child === parent || child.startsWith(parent.replace(/\/$/, "") + "/");

function goesInto(folders, p, cwd) {
  const at = forms(p, cwd);
  return folders.find((f) => f.places.some((place) => at.some((a) => within(a, place))));
}

// Would a search that starts at this folder walk into a private one?
function liesAbove(folders, p, cwd) {
  const at = forms(p, cwd);
  return folders.find((f) => f.places.some((place) => at.some((a) => a !== place && within(place, a))));
}

// One sign out of a set, as in [ab], [!a] or [[:alpha:]]. For the comparison it is a "?".
const BRACKETS = /\[[!^]?\]?(?:\[[:.=](?:[^\[\]]{0,30}|.)[:.=]\]|[^\]]){0,200}\]/g;

// Does this name fit a pattern with * and ? in it? Sign by sign, so that no text can make it slow.
function fits(name, pattern) {
  let n = 0, p = 0, star = -1, back = 0;
  while (n < name.length) {
    if (pattern[p] === "*") { star = p++; back = n; }
    else if (p < pattern.length && (pattern[p] === "?" || pattern[p] === name[n])) { p++; n++; }
    else if (star >= 0) { p = star + 1; n = ++back; }
    else return false;
  }
  while (pattern[p] === "*") p++;
  return p === pattern.length;
}

// One part of a path with every set as "?" and every group in braces as "*".
function simple(part) {
  let out = part.replace(BRACKETS, "?");
  for (let i = 0; i < 10 && out.includes("{"); i++) out = out.replace(/\{[^{}]*\}/g, "*");
  return out;
}

// The words that braces stand for: {a/b,c*/d} is a/b and c*/d. At most 64 for one word.
function spelledOut(word) {
  if (!word.includes("{")) return [word];
  const out = new Set([word, ...word.split(/[{},]+/).filter(Boolean)]);
  const todo = word.length > 4000 ? [] : [word];
  let made = 1;
  while (todo.length) {
    const w = todo.pop();
    const close = w.indexOf("}", w.indexOf("{"));
    const open = close < 0 ? -1 : w.lastIndexOf("{", close);
    if (open < 0) { out.add(w); continue; }
    const inside = w.slice(open + 1, close);
    const pieces = inside.includes(",") ? inside.split(",") : ["*"];
    made += pieces.length - 1;
    if (made > 64) { out.add(w); break; }
    for (const piece of pieces) todo.push(w.slice(0, open) + piece + w.slice(close + 1));
  }
  for (const w of todo) out.add(w);
  return [...out];
}

// A path with * or ? in it: compare it with each private folder part by part.
// Once as it is written, and once with the links before the first wildcard followed.
function patternReaches(folders, pattern, cwd) {
  const full = expand(pattern, cwd);
  const first = full.search(/[*?\[{]/);
  const cut = first < 0 ? full.length : Math.max(full.lastIndexOf("/", first), full.lastIndexOf("\\", first)) + 1;
  const wants = [path.resolve(cwd, full), path.resolve(followLinks(cwd, full.slice(0, cut)), full.slice(cut))]
    .map((w) => flat(w).split("/"));
  return folders.find((f) => f.places.some((place) => wants.some((want) => {
    const parts = place.split("/");
    for (let i = 0; i < parts.length; i++) {
      if (want[i] === undefined) return false;
      if (want[i] === "**") return true;
      if (!fits(parts[i], simple(want[i]))) return false;
    }
    return true;
  })));
}

const wild = (p) => /[*?\[{]/.test(p);

// The private folder that a word or a path goes into, with its braces spelled out.
function reaches(folders, word, cwd) {
  // ${HOME} and ${PWD} first, because their braces are no list.
  for (const w of spelledOut(expand(word, cwd))) {
    const hit = goesInto(folders, w, cwd) || (wild(w) && patternReaches(folders, w, cwd));
    if (hit) return hit;
  }
  return undefined;
}

function checkCommand(folders, command, cwd) {
  // Without quotes, once with "\" as an escape and once with "\" as a separator.
  const bare = command.normalize("NFC").replace(/["'`]/g, "");
  for (const text of [bare.replace(/\\(?=.)/g, ""), bare.split("\\").join("/")]) {
    const low = text.toLowerCase();
    for (const f of folders) {
      const name = f.places[0].split("/").pop().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      if (new RegExp("(^|[^\\w.-])" + name + "(?![\\w-]|\\.\\w)").test(low)) refuse("the command names " + f.line);
    }
  }
  const quoted = [...command.matchAll(/"([^"]*)"|'([^']*)'/g)].map((m) => m[1] || m[2] || "");
  const plain = bare.split("\\").join("");
  // Once without a cut at "=", because a set may be written [[=q=]] and a lone "[" may stand before it.
  const words = new Set([...quoted, ...plain.split(/[\s;&|<>()]+/),
    ...[bare, plain, plain.replace(BRACKETS, "?")].flatMap((text) => text.split(/[\s;&|<>()=]+/))]);
  for (const word of words) {
    if (!word || word.startsWith("-")) continue;
    const hit = reaches(folders, word, cwd);
    if (hit) refuse("the command reaches into " + hit.line);
  }
}

// The ways a connector may write one path: as it is, without the signs around it, as a file address, with %20 in it.
function spellings(value) {
  const out = new Set([value]);
  let from = 0, to = value.length;
  while (from < to && /[\s"'`<]/.test(value[from])) from++;
  while (to > from && /[\s"'`>]/.test(value[to - 1])) to--;
  const trimmed = value.slice(from, to);
  out.add(trimmed);
  const address = /^file:(?:\/\/[^\/\\]*)?(?=[\/\\])/i;
  const local = trimmed.replace(address, "").split(/[?#]/, 1)[0];
  if (address.test(trimmed)) out.add(local).add(local.replace(/^[\/\\](?=[a-z]:)/i, ""));
  // A lone % sign, or a code that is no letter, does not stop the codes beside it from being read.
  const read = (codes) => Buffer.from(codes.split("%").join(""), "hex").toString("utf8");
  for (const p of [...out]) out.add(p.replace(/(?:%[0-9a-f]{2})+/gi, read));
  // Nothing opens a longer path as it is written, but a tool may shorten it first.
  return [...out].map((p) => (p.length > 4000 ? path.normalize(p) : p)).filter((p) => p.length <= 4000);
}

// Does the tool's own name say that it walks through folders?
const WALKS = /search|find|grep|glob|tree|walk|recurs|crawl|scan|index|locate|query/i;

// MCP and other tools: any value whose name says it is a path.
function checkOther(folders, value, key, cwd, walks) {
  if (typeof value === "string") {
    if (!/path|file|dir|folder|uri|root/i.test(key)) return;
    for (const p of spellings(value)) {
      const hit = reaches(folders, p, cwd);
      if (hit) refuse(hit.line);
      const above = walks && liesAbove(folders, p, cwd);
      if (above) refuse("this tool would walk into " + above.line + ". Name a narrower folder");
    }
  } else if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) checkOther(folders, v, Array.isArray(value) ? key : k, cwd, walks);
  }
}

function main() {
  const call = JSON.parse(fs.readFileSync(0, "utf8"));
  if (!call || typeof call.tool_name !== "string") throw new Error("the call has no tool name");
  const folders = readList();
  if (!folders.length) return;
  const tool = call.tool_name;
  const input = call.tool_input || {};
  const cwd = call.cwd || project;

  if (/^(Bash|PowerShell|Monitor)$/.test(tool)) {
    if (typeof input.command === "string") checkCommand(folders, input.command, cwd);
    return;
  }
  if (tool === "Grep" || tool === "Glob") {
    const from = input.path || cwd;
    const into = goesInto(folders, from, cwd);
    if (into) refuse(into.line);
    const pattern = tool === "Glob" ? input.pattern : input.glob;
    const base = path.resolve(cwd, expand(from, cwd));
    if (pattern && spelledOut(pattern).some((p) => goesInto(folders, p, base))) refuse("the pattern names a private folder");
    const above = tool === "Grep" ? liesAbove(folders, from, cwd) : pattern && reaches(folders, pattern, base);
    if (above) refuse("this search would walk into " + above.line + ". Search a narrower folder");
    return;
  }
  if (/^(Read|Edit|Write|NotebookEdit)$/.test(tool)) {
    for (const p of [input.file_path, input.notebook_path]) {
      const hit = typeof p === "string" && goesInto(folders, p, cwd);
      if (hit) refuse(hit.line);
    }
    return;
  }
  if (tool === "Agent" || tool === "Task") return; // the helper's own calls are checked
  checkOther(folders, input, "", cwd, WALKS.test(tool.startsWith("mcp__") ? tool.split("__").slice(2).join("__") : tool));
}

// Anything unexpected refuses the call. A guard that fails must not open the door.
try {
  main();
} catch (err) {
  refuse("the guard itself failed (" + err.message + "), so the call is refused");
}
