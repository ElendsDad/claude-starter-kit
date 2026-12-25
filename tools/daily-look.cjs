// A daily look at your own Claude Code sessions:  node daily-look.cjs
// Run it in your project folder. --help says what it prints.
// It reads files and writes to the screen. It writes no file and sends nothing.
// It never prints a line of a conversation, a path, an option or a value.
const fs = require("fs");
const os = require("os");
const path = require("path");

const HELP = "node daily-look.cjs   (run it in your project folder)\n" +
  "Prints three short tables about the last 24 hours: commands written again and again,\n" +
  "calls that were refused, and the size of what loads at every start.\n" +
  "It reads CLAUDE_CONFIG_DIR, or the .claude folder in your home folder.\n" +
  "It ends with 0 when it read everything, 1 when something was UNREADABLE, 2 when it could not look at all.\n";

const HOUR = 3600 * 1000;
const AGAIN = 3;            // "again and again" starts here
const ROWS = 15;            // rows in a table
const LONGEST = 64 << 20;   // a longer line is not read
const BIG = 4 << 20;        // Claude Code skips a bigger memory file

const now = Date.now();
const since = now - 24 * HOUR;
const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), ".claude");

const seen = { files: 0, opened: 0, lines: 0, badFiles: 0, badLines: 0, badFolders: 0, writing: 0 };
const commands = new Map();
const refused = new Map();
let otherErrors = 0;
let commandCalls = 0;

const add = (map, key) => map.set(key, (map.get(key) || 0) + 1);

// ---------- what a command is called ----------

// The words and joints of a shell command. Quotes stay inside their word, and
// the body of a here-document is stepped over. Returns null when it is cut off.
function words(command) {
  const s = command.replace(/\\\r?\n/g, "");
  const out = [];
  const docs = [];
  let word = null;
  let i = 0;
  const push = () => { if (word !== null) out.push({ w: word }); word = null; };
  const joint = (op) => { push(); out.push({ op }); };
  // The mark that ends a here-document, read after its "<<".
  function docMark() {
    const tabs = s[i] === "-";
    if (tabs) i++;
    const m = /^[ \t]*(?:'([^'\n]*)'|"([^"\n]*)"|\\?([^\s;&|<>()]+))/.exec(s.slice(i));
    if (!m) return null;
    i += m[0].length;
    return { end: m[1] !== undefined ? m[1] : m[2] !== undefined ? m[2] : m[3], tabs };
  }
  // Steps over the bodies that begin here. False when one never ends.
  function overBodies(list) {
    for (const doc of list.splice(0)) {
      let found = false;
      while (i < s.length && !found) {
        let end = s.indexOf("\n", i);
        if (end < 0) end = s.length;
        const line = s.slice(i, end).replace(/\r$/, "");
        found = (doc.tabs ? line.replace(/^\t+/, "") : line) === doc.end;
        i = end + 1;
      }
      if (!found) return false;
    }
    return true;
  }
  // Reads to the closing mark, past quotes and brackets inside it. "plain" is
  // false for a closing mark that is a quote.
  function upTo(close) {
    const start = i;
    const inside = [];
    const plain = close === ")" || close === "`" || close === "}";
    while (i < s.length) {
      const c = s[i];
      if (c === close) { i++; return s.slice(start, i); }
      if (c === "\\" && close !== "'") { i += 2; continue; }
      // A here-document inside brackets. Its quotes and brackets are only text.
      if (plain && c === "<" && s[i + 1] === "<") {
        if (s[i + 2] === "<") { i += 3; continue; }
        i += 2;
        const doc = docMark();
        if (!doc) return null;
        inside.push(doc);
        continue;
      }
      if (plain && c === "\n" && inside.length) { i++; if (!overBodies(inside)) return null; continue; }
      if (close !== "'") {
        if (c === "$" && (s[i + 1] === "(" || s[i + 1] === "{")) {
          const end = s[i + 1] === "(" ? ")" : "}";
          i += 2;
          const inner = upTo(end);
          if (inner === null || /(^|[;&|\n(])\s*case\s/.test(inner)) return null;
          continue;
        }
        if (close !== "\"" && (c === "'" || c === "\"" || c === "(")) {
          i++; if (upTo(c === "(" ? ")" : c) === null) return null; continue;
        }
        if (close !== "`" && c === "`") { i++; if (upTo("`") === null) return null; continue; }
      }
      i++;
    }
    return null;
  }
  while (i < s.length) {
    const c = s[i];
    if (c === "$" && s[i + 1] === "'") {
      // $'...' takes a backslash before a quote.
      const m = /^\$'(?:[^'\\]|\\[\s\S])*'/.exec(s.slice(i));
      if (!m) return null;
      word = (word || "") + m[0];
      i += m[0].length;
    } else if (c === "(" && (s[i + 1] === "(" || (word !== null && word.endsWith("=")))) {
      // Arithmetic, or the list of a variable. Neither starts a program.
      i++;
      const inner = upTo(")");
      if (inner === null) return null;
      if (word !== null && word.endsWith("=")) word += "()";
    } else if (c === "'" || c === "\"" || c === "`") {
      i++;
      const inner = upTo(c);
      if (inner === null) return null;
      word = (word || "") + c + inner;
    } else if (c === "$" && (s[i + 1] === "(" || s[i + 1] === "{")) {
      const close = s[i + 1] === "(" ? ")" : "}";
      i += 2;
      const inner = upTo(close);
      if (inner === null || /(^|[;&|\n(])\s*case\s/.test(inner)) return null;
      word = (word || "") + "$(" + inner;
    } else if (c === "\\") {
      word = (word || "") + (s[i + 1] || "");
      i += 2;
    } else if (c === "#" && word === null) {
      while (i < s.length && s[i] !== "\n") i++;
    } else if (c === " " || c === "\t" || c === "\r") {
      push(); i++;
    } else if (c === "\n") {
      joint(";"); i++;
      if (!overBodies(docs)) return null;
    } else if (c === "<" && s[i + 1] === "<" && s[i + 2] !== "<") {
      push(); i += 2;
      const doc = docMark();
      if (!doc) return null;
      docs.push(doc);
      out.push({ doc: true });
    } else if (c === "<" || c === ">") {
      // A number right before it is a stream, not a word.
      if (word !== null && /^\d$/.test(word)) word = null;
      push();
      const m = /^(<<<|>>|<>|>\||>&|<&|<|>)/.exec(s.slice(i));
      i += m[0].length;
      out.push({ redirect: true });
    } else if (c === "&" && s[i + 1] === ">") {
      push(); i += s[i + 2] === ">" ? 3 : 2;
      out.push({ redirect: true });
    } else if (";&|()".includes(c)) {
      const two = s.slice(i, i + 2);
      const op = two === "&&" || two === "||" || two === ";;" ? two : c;
      joint(op); i += op.length;
    } else {
      word = (word || "") + c; i++;
    }
  }
  push();
  return docs.length ? null : out;
}

const SUBCOMMANDS = {
  git: "add am apply bisect blame branch checkout cherry-pick clean clone commit config diff fetch grep init log ls-files ls-remote merge mv pull push rebase remote reset restore revert rev-parse rm show stash status switch tag worktree",
  gh: "api auth issue pr release repo run search workflow",
  npm: "audit build ci init install ls outdated publish run start test update",
  pnpm: "add build install run test update",
  yarn: "add build install run test",
  pip: "freeze install list show uninstall",
  pip3: "freeze install list show uninstall",
  docker: "build compose exec images logs pull push ps run stop",
  kubectl: "apply delete describe exec get logs",
  cargo: "build check clippy fmt run test",
  go: "build fmt mod run test vet",
  "apt-get": "install remove update upgrade",
  apt: "install remove update upgrade",
  brew: "install uninstall update upgrade",
  systemctl: "restart start status stop",
  claude: "config doctor mcp plugin update",
};
for (const k of Object.keys(SUBCOMMANDS)) SUBCOMMANDS[k] = new Set(SUBCOMMANDS[k].split(" "));

// Programs that are given a script as text, and the option that does it.
const SCRIPTED = {
  python: /^-c$/, python3: /^-c$/, node: /^(-e|-p|--eval|--print)$/, bash: /^-l?c$/, sh: /^-c$/,
  zsh: /^-l?c$/, ruby: /^-e$/, perl: /^-[a-zA-Z]*[eE]$/, awk: null, sed: null, psql: /^-c$/,
  pwsh: /^-c(ommand)?$/i, powershell: /^-c(ommand)?$/i,
};

const SKIP_WORDS = new Set(["if", "then", "else", "elif", "fi", "do", "done", "while", "until", "!", "{", "}", "time", "esac"]);

// A name that may be shown: short, plain, and not shaped like a key.
function plainName(name) {
  if (!/^[A-Za-z_\[.][A-Za-z0-9_.+\-\[\]]{0,23}$/.test(name)) return false;
  if ((name.match(/\d/g) || []).length > 3) return false;
  return !(/[a-z]/.test(name) && /[A-Z]/.test(name) && /\d/.test(name));
}

// The one rule that keeps a typed word off the screen, however the command was
// taken apart: a name is shown only when it is a program that is really there.
const EVERYWHERE = new Set((". [ alias bg break cd command continue echo eval exec exit export false fg hash help " +
  "jobs kill local popd printf pushd pwd read readonly return set shift source test trap true type ulimit umask " +
  "unalias unset wait").split(" "));
const found = new Map();

function isFile(file) {
  if (!found.has(file)) {
    let there = false;
    try { there = fs.statSync(file).isFile(); } catch { /* not there */ }
    found.set(file, there);
  }
  return found.get(file);
}

// A path is shown only when the file it leads to is a program: by how it begins, or by the ending of a script.
// A document that is only called by mistake keeps its name off the screen, whatever its rights are.
const SCRIPT = /\.(cjs|mjs|js|ts|py|sh|bash|zsh|fish|rb|pl|php|ps1|bat|cmd|exe|com)$/i;
const BEGINS = /^(2321|4d5a|7f454c46|feedface|feedfacf|cefaedfe|cffaedfe|cafebabe)/;
const programs = new Map();
function isProgramFile(file) {
  if (!isFile(file)) return false;
  if (!programs.has(file)) {
    let yes = SCRIPT.test(file);
    try {
      const fd = fs.openSync(file, "r");
      const b = Buffer.alloc(4);
      const got = fs.readSync(fd, b, 0, 4, 0);
      fs.closeSync(fd);
      yes = yes || BEGINS.test(b.toString("hex", 0, got));
    } catch { /* it may not look, so the ending decides */ }
    programs.set(file, yes);
  }
  return programs.get(file);
}

function isProgram(word, name, cwd) {
  if (/[\\/]/.test(word)) {
    const full = word.startsWith("~" + "/") ? os.homedir() + word.slice(1) : path.resolve(cwd, word);
    return isProgramFile(full);
  }
  if (EVERYWHERE.has(name) || SUBCOMMANDS_HAS(name) || Object.prototype.hasOwnProperty.call(SCRIPTED, name)) return true;
  const ends = process.platform === "win32" ? [".exe", ".cmd", ".bat", ""] : [""];
  return (process.env.PATH || "").split(path.delimiter).some((d) => d && ends.some((e) => isFile(path.join(d, word + e))));
}
const SUBCOMMANDS_HAS = (name) => Object.prototype.hasOwnProperty.call(SUBCOMMANDS, name);

function labelOf(parts, hasDoc, cwd) {
  // Quotes around one plain path are taken off.
  const first = parts[0].replace(/^(["'])([^"'$`\s]+)\1$/, "$2");
  if (/["'$`]/.test(first)) return "(a program named by a variable or in quotes)";
  const name = first.split(/[\\/]/).pop().replace(/\.exe$/i, "");
  if (!plainName(name) || !isProgram(first, name, cwd)) return "(a name it does not show)";
  let label = name;
  const list = Object.prototype.hasOwnProperty.call(SUBCOMMANDS, name) && SUBCOMMANDS[name];
  if (list) {
    let i = 1;
    while (name === "git" && (parts[i] === "-C" || parts[i] === "-c")) i += 2;
    while (name === "git" && parts[i] === "--no-pager") i++;
    if (list.has(parts[i])) label += " " + parts[i];
  }
  if (Object.prototype.hasOwnProperty.call(SCRIPTED, name)) {
    const flag = SCRIPTED[name];
    if (hasDoc || (flag && parts.slice(1).some((p) => flag.test(p)))) label += " (script typed into the call)";
  }
  return label;
}

// One label for each program that a command starts.
function labels(command, cwd) {
  const list = words(command);
  if (!list) return ["(a command it could not take apart)"];
  const out = [];
  let parts = [];
  let hasDoc = false;
  let skipNext = false;
  let inTest = false;
  const flush = () => {
    let k = 0;
    while (k < parts.length && (SKIP_WORDS.has(parts[k]) || /^[A-Za-z_]\w*(\[[^\]]*\])?\+?=/.test(parts[k]))) k++;
    const rest = parts.slice(k);
    if (rest.length && rest[0] !== "for" && rest[0] !== "select" && rest[0] !== "function") out.push(labelOf(rest, hasDoc, cwd));
    parts = [];
    hasDoc = false;
  };
  for (let n = 0; n < list.length; n++) {
    const t = list[n];
    if (inTest) { if (t.w === "]]" || t.w === "))") inTest = false; continue; }
    if (t.doc) { hasDoc = true; continue; }
    if (t.redirect) { skipNext = true; continue; }
    if (t.op) {
      // name ( ) is the start of a function, not a call of the name.
      if (t.op === "(" && list[n + 1] && list[n + 1].op === ")") { parts = []; n++; continue; }
      flush(); skipNext = false; continue;
    }
    if (skipNext) { skipNext = false; continue; }
    // The words of a case are patterns. Stop there, so that none is shown.
    const atStart = parts.every((p) => SKIP_WORDS.has(p));
    if (atStart && t.w === "case") break;
    if (atStart && t.w === "[[") { inTest = true; continue; }
    parts.push(t.w);
  }
  flush();
  return out;
}

// ---------- what a refusal is ----------

// The opening words Claude Code itself writes. The first that fits counts.
const REFUSALS = [
  [/^(PreToolUse|PermissionRequest):[\w-]+ hook (blocking )?error|^Hook PreToolUse:[\w-]+ denied|^DENIED by the private folder guard/, "a hook said no"],
  [/^The user doesn't want to (proceed with this tool use|take this action)/, "the person said no"],
  [/denied by the Claude Code auto mode classifier/, "auto mode said no"],
  [/^Permission for this (command|action|tool use) was denied by a built-in/, "a built-in safety check said no"],
  [/^Permission to use [\w-]+( with .{0,200})? has been denied because Claude Code is running in don't ask mode/, "not allowed in this permission mode"],
  [/^Permission to use [\w-]+.{0,300}has been denied|has been denied by (your|permission|a) .{0,40}rule/s, "a permission rule said no"],
  [/^Permission for this (command|action|tool use) (was|has been) denied/, "permission was not given"],
  [/^Claude requested permissions? to .{0,300}(haven't granted|not granted)/s, "permission was not given"],
  [/^(File is in a directory that is denied by your permission settings|Directory is blocked by your organization)/, "a permission rule said no"],
  [/^This (command|write) was blocked because/, "a built-in safety check said no"],
  [/^(This (command|call|skill) (needs|requires) approval|This call has not run: its permission check|Reading this file needs approval)|^.{0,300}needs approval\. The path is/s, "permission was not given"],
];
// A refusal in words that are not above still says one of these.
const SOUNDS_REFUSED = /\b(denied|blocked|needs approval|requires approval)\b/i;

const TOOLS = new Set(("Agent Artifact Bash Edit Glob Grep Monitor NotebookEdit PowerShell Read Skill Task " +
  "ToolSearch WebFetch WebSearch Workflow Write").split(" "));
const toolName = (n) => (TOOLS.has(n) ? n : typeof n !== "string" ? "(a call it did not see)" :
  n.startsWith("mcp__") ? "(a connector tool)" : "(another tool)");

function textOf(content) {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content.map((b) => (b && typeof b.text === "string" ? b.text : "")).join("\n");
}

// ---------- reading ----------

const doneCalls = new Set();
const doneResults = new Set();
const KNOWN_ROWS = new Set(["user", "assistant", "system", "summary", "attachment", "progress", "queue-operation",
  "file-history-snapshot", "last-prompt", "ai-title", "custom-title", "mode", "permission-mode", "agent-name", "call-started"]);

// The parts of a message it knows. Any other kind could be a call or a refusal in a new form.
const KNOWN_PARTS = /^(text|thinking|redacted_thinking|tool_use|tool_result|image|document|tool_reference|search_result|compaction|server_tool_use|mcp_tool_use|\w+_tool_result)$/;

// Returns "known" for a row of a kind it knows, "other" for one it does not,
// and "bad" for a row that should hold something it can not find.
function takeRow(row, names, met) {
  if (!row || typeof row !== "object" || typeof row.type !== "string") return "bad";
  const known = KNOWN_ROWS.has(row.type) ? "known" : "other";
  const old = typeof row.timestamp === "string" && Date.parse(row.timestamp) < since;
  // Only the two kinds below hold a message with its time. One in a row of another kind is a new form.
  // A message without a time is a copy that Claude Code keeps of what it sent.
  if (known === "other" && row.message && typeof row.message === "object" && typeof row.timestamp === "string" && !old) return "bad";
  if (row.type !== "user" && row.type !== "assistant") return known;
  const content = row.message && row.message.content;
  if (typeof content === "string") return known;
  if (!Array.isArray(content)) return "bad";
  let strange = false;
  for (const block of content) {
    if (!block || typeof block !== "object" || !KNOWN_PARTS.test(block.type)) { if (!old) strange = true; continue; }
    if (block.type === "tool_result") {
      met.results++;
      // Something else than is_error says yes here: it may be the same mark under a new name.
      if (!old && Object.keys(block).some((k) => k !== "is_error" && block[k] === true)) strange = true;
    }
    if (block.type === "tool_use") {
      names.set(block.id, block.name);
      if (old || doneCalls.has(block.id)) continue;
      doneCalls.add(block.id);
      if (typeof block.name !== "string") { strange = true; continue; }
      // A command under the name of a tool it does not know. A connector may well have one.
      if (!TOOLS.has(block.name) && !block.name.startsWith("mcp__") && block.input && typeof block.input.command === "string") strange = true;
      if (/^(Bash|PowerShell|Monitor)$/.test(block.name) && block.input && typeof block.input.command === "string") {
        commandCalls++;
        // PowerShell quotes in another way, so nothing of it is taken apart.
        const found = block.name === "PowerShell" ? ["(a PowerShell command)"] : labels(block.input.command, typeof row.cwd === "string" ? row.cwd : process.cwd());
        for (const label of found) add(commands, label);
      } else if (/^(Bash|PowerShell)$/.test(block.name)) strange = true;   // a command call without its command
    } else if (block.type === "tool_result" && block.is_error) {
      if (old || doneResults.has(block.tool_use_id)) continue;
      doneResults.add(block.tool_use_id);
      const text = textOf(block.content).slice(0, 600).replace(/^\s*(<tool_use_error>)?\s*(Error:\s*)?/, "");
      const hit = REFUSALS.find(([rx]) => rx.test(text));
      // What a program printed, or what the computer's own file rights said, is
      // no refusal by Claude Code.
      const ownError = /^(Exit code \d|EACCES|EPERM|ENOENT)/.test(text);
      const why = hit ? hit[1] : row.toolDenialKind || (!ownError && SOUNDS_REFUSED.test(text.slice(0, 300)))
        ? "refused, in words it does not know" : null;
      if (why) add(refused, toolName(names.get(block.tool_use_id)) + "\t" + why);
      else otherErrors++;
    }
  }
  return strange ? "bad" : known;
}

// Line by line, a chunk at a time. A whole file is never held.
function readSession(file, mtime) {
  const names = new Map();
  const met = { results: 0 };
  const chunk = Buffer.alloc(1 << 20);
  let held = [];
  let size = 0;
  let tooLong = false;
  let rows = 0;
  let known = 0;
  let fd;
  const line = (last) => {
    const text = tooLong ? null : Buffer.concat(held).toString("utf8").trim();
    held = []; size = 0;
    const wasLong = tooLong;
    tooLong = false;
    if (text === "") return;
    seen.lines++;
    rows++;
    if (wasLong) { seen.badLines++; return; }
    let row;
    try { row = JSON.parse(text); } catch {
      // The last line of a session that is running may be half written.
      if (last && now - mtime < HOUR / 6) { seen.writing++; rows--; } else seen.badLines++;
      return;
    }
    const kind = takeRow(row, names, met);
    if (kind === "bad") seen.badLines++;
    else if (kind === "known") known++;
  };
  const keep = (part) => {
    size += part.length;
    if (size > LONGEST) { tooLong = true; held = []; } else if (!tooLong) held.push(Buffer.from(part));
  };
  try {
    fd = fs.openSync(file, "r");
    for (;;) {
      const got = fs.readSync(fd, chunk, 0, chunk.length, null);
      if (!got) break;
      let from = 0;
      for (;;) {
        const end = chunk.indexOf(10, from);
        if (end < 0 || end >= got) break;
        keep(chunk.subarray(from, end));
        line(false);
        from = end + 1;
      }
      keep(chunk.subarray(from, got));
    }
    line(true);
    seen.opened++;
    // Rows, and not one of a kind it knows, or answers to calls and not one call: the form has changed.
    if (rows && (!known || (met.results && !names.size))) seen.badFiles++;
  } catch {
    seen.badFiles++;
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

// Session files sit at projects/NAME/ID.jsonl, and those of helpers somewhere
// under projects/NAME/ID/subagents/. Other .jsonl files are not sessions.
function walk(dir, depth, inHelpers) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) {
    if (err.code !== "ENOENT") seen.badFolders++;
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (depth === 0 && e.isSymbolicLink()) {
      try { isDir = fs.statSync(full).isDirectory(); } catch { seen.badFolders++; continue; }
    }
    if (isDir) {
      if (depth === 0 || inHelpers) walk(full, depth + 1, inHelpers);
      else if (depth === 1) walk(full, depth + 1, false);
      else if (depth === 2 && e.name === "subagents") walk(full, depth + 1, true);
    } else if (e.name.endsWith(".jsonl") && (depth === 1 || (inHelpers && e.name !== "journal.jsonl"))) {   // a journal lists the helpers of a workflow
      seen.files++;
      let st;
      try { st = fs.statSync(full); } catch { seen.badFiles++; continue; }
      if (st.mtimeMs >= since) readSession(full, st.mtimeMs);
    }
  }
}

// ---------- what loads at every start ----------

const loads = [];
const loaded = new Set();

// Text of a file, or null when it is not there. "?" marks one it may not read.
function load(file, what, cut) {
  let real;
  try { real = fs.realpathSync(file); } catch (err) {
    if (err.code !== "ENOENT" && err.code !== "ENOTDIR") loads.push({ what, chars: "?" });
    return null;
  }
  if (loaded.has(real)) return "";
  try {
    const st = fs.statSync(real);
    if (!st.isFile()) return null;
    loaded.add(real);
    if (st.size > BIG) return "";
    let text = fs.readFileSync(real, "utf8");
    if (cut) text = text.split("\n").slice(0, 200).join("\n").slice(0, 25000);
    loads.push({ what, chars: text.length });
    return text;
  } catch {
    loads.push({ what, chars: "?" });
    return null;
  }
}

// A rules file and what it takes in with @, four steps deep at most.
function memory(file, what, depth = 0) {
  const text = load(file, what);
  if (!text || depth >= 4) return text;
  const plain = text.replace(/^(```|~~~)[\s\S]*?^\1/gm, "").replace(/`[^`\n]*`/g, "");
  // A space in the name of a file is written with a backslash before it.
  for (const m of plain.matchAll(/(?:^|\s)@((?:\\ |[^\s])+)/g)) {
    let to = m[1].split("\\ ").join(" ").replace(/[.,;:)]+$/, "");
    if (to.startsWith("~" + "/")) to = os.homedir() + to.slice(1);
    memory(path.resolve(path.dirname(file), to), "a file taken in with @", depth + 1);
  }
  return text;
}

function rules(dir, what, depth = 0) {
  let entries;
  try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (err) {
    if (err.code !== "ENOENT" && err.code !== "ENOTDIR") loads.push({ what, chars: "?" });
    return;
  }
  for (const e of entries) {
    const full = path.join(dir, e.name);
    let isDir = e.isDirectory();
    if (e.isSymbolicLink()) { try { isDir = fs.statSync(full).isDirectory(); } catch { /* load() reports it */ } }
    if (isDir) { if (depth < 5) rules(full, what, depth + 1); continue; }
    if (!e.name.endsWith(".md")) continue;
    // A rule with "paths" at its head loads only when such a file is opened.
    let head = "";
    try {
      const fd = fs.openSync(full, "r");
      const b = Buffer.alloc(4096);
      head = b.toString("utf8", 0, fs.readSync(fd, b, 0, b.length, 0));
      fs.closeSync(fd);
    } catch { /* load() reports it */ }
    const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(head);
    if (!front || !/^paths\s*:/m.test(front[1])) memory(full, what);
  }
}

function startLoad(here) {
  const managed = process.platform === "darwin" ? "/Library/Application Support/ClaudeCode/CLAUDE.md"
    : process.platform === "win32" ? "C:\\Program Files\\ClaudeCode\\CLAUDE.md" : "/etc/claude-code/CLAUDE.md";
  const own = path.join(configDir, "CLAUDE.md");
  memory(managed, "CLAUDE.md set by an organisation");
  memory(own, "your own CLAUDE.md, for every project");
  // These two do not count as a CLAUDE.md of the project.
  const real = (file) => { try { return fs.realpathSync(file); } catch { return null; } };
  const notProject = new Set([real(managed), real(own)]);
  rules(path.join(configDir, "rules"), "your own rules file");
  const up = [];
  for (let d = here; d !== path.dirname(d); d = path.dirname(d)) up.unshift(d);
  let claudeFile = false;
  for (const d of up) {
    const where = d === here ? "of this folder" : "of a folder above";
    // The .claude folder in your home folder was counted above.
    for (const [file, what] of [["CLAUDE.md", "CLAUDE.md "], [path.join(".claude", "CLAUDE.md"), ".claude/CLAUDE.md "],
      ["CLAUDE.local.md", "CLAUDE.local.md "]]) {
      const full = path.join(d, file);
      if (memory(full, what + where) !== null && !notProject.has(real(full))) claudeFile = true;
    }
    rules(path.join(d, ".claude", "rules"), "a rules file " + where);
  }
  // By default AGENTS.md is read only where there is no CLAUDE.md.
  if (!claudeFile) {
    for (const d of up) {
      memory(path.join(d, "AGENTS.md"), "AGENTS.md");
      memory(path.join(d, ".claude", "AGENTS.md"), ".claude/AGENTS.md");
    }
  }
  let root = here;
  for (const d of up) if (fs.existsSync(path.join(d, ".git"))) root = d;
  const key = root.replace(/[^A-Za-z0-9]/g, "-");
  load(path.join(configDir, "projects", key, "memory", "MEMORY.md"), "auto memory (its first part)", true);
}

// ---------- the three tables ----------

const n = (x) => x.toLocaleString("en-US");

function table(title, head, rows, empty) {
  console.log("\n" + title);
  if (!rows.length) return console.log("  " + empty);
  console.log("  " + head);
  for (const r of rows) console.log("  " + r);
}

function main() {
  const args = process.argv.slice(2);
  if (args.length) {
    process.stdout.write(HELP);
    process.exitCode = args.length === 1 && args[0] === "--help" ? 0 : 2;
    return;
  }
  console.log("DAILY LOOK, the last 24 hours on this computer");
  let top;
  try { top = fs.readdirSync(configDir); } catch (err) {
    console.log("UNREADABLE: the folder of Claude Code can not be read (" + err.code + "). Nothing was looked at.");
    process.exitCode = 2;
    return;
  }
  if (top.includes("projects")) walk(path.join(configDir, "projects"), 0, false);
  startLoad(process.cwd());

  const badLoads = loads.filter((l) => l.chars === "?").length;
  const bad = seen.badFiles + seen.badLines + seen.badFolders;
  console.log("Read " + n(seen.opened) + " of " + n(seen.files) + " session files" + (seen.badFolders ? " it could see" : "") +
    ", " + n(seen.lines) + " lines. Files not changed for 24 hours are not opened.");
  if (bad + badLoads) console.log("UNREADABLE (session files: " + n(seen.badFiles) + ", lines: " + n(seen.badLines) +
    ", folders: " + n(seen.badFolders) + ", files that load at a start: " + n(badLoads) + "). The tables are short of them.");
  if (seen.writing) console.log("Still being written, left for next time: " + n(seen.writing) + " last lines.");

  // Three different things, never one zero.
  const nothing = (what) => (bad && seen.lines <= seen.badLines ? "UNREADABLE: no line could be read."
    : !seen.opened && !bad ? "no session in 24 hours."
      : bad ? "UNREADABLE in part: " + what + " in the part that could be read."
        : "nothing found: " + what + ".");

  const again = [...commands].filter(([, c]) => c >= AGAIN).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  table("1. Commands written again and again (" + AGAIN + " times or more" +
    (commandCalls ? ", from " + n(commandCalls) + " command calls" : "") + ")",
    "times  program", again.slice(0, ROWS).map(([k, c]) => String(n(c)).padStart(5) + "  " + k),
    nothing("no command came " + AGAIN + " times"));
  if (again.length > ROWS) console.log("  and " + n(again.length - ROWS) + " more");

  const no = [...refused].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  table("2. Calls that were refused", "times  tool                why",
    no.slice(0, ROWS).map(([k, c]) => { const [tool, why] = k.split("\t"); return String(n(c)).padStart(5) + "  " + tool.padEnd(19) + " " + why; }),
    nothing("no call it knows as refused"));
  if (no.length > ROWS) console.log("  and " + n(no.length - ROWS) + " more");
  if (otherErrors) console.log("  Other calls that ended in an error, not counted as refused: " + n(otherErrors));

  const total = loads.reduce((sum, l) => sum + (l.chars === "?" ? 0 : l.chars), 0);
  table("3. What loads at every start, for the folder this was run in", "characters  what",
    loads.map((l) => (l.chars === "?" ? "UNREADABLE" : n(l.chars).padStart(10)) + "  " + l.what),
    "nothing found: no file that loads at a start.");
  if (loads.length > badLoads) console.log("  " + n(total).padStart(10) + "  together" + (badLoads ? ", without the UNREADABLE ones" : "") +
    (total > 5000 ? ". Over 5,000: see what can move one step away." : ""));
  process.exitCode = bad + badLoads ? 1 : 0;
}

try { main(); } catch (err) {
  // The message of an error can hold a path, so only its code is shown.
  console.log("UNREADABLE: the look itself failed (" + (err.code || err.name) + "). Do not read the tables as complete.");
  process.exitCode = 2;
}
