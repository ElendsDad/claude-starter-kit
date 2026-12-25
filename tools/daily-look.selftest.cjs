// Self-test of the daily look:  node daily-look.selftest.cjs
// With --plant it must FAIL. It works in a throwaway folder only.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
let failed = 0;
const check = (what, ok) => { if (!ok) failed++; console.log((ok ? "  ok    " : "  FAIL  ") + what); };

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "dailylook-")));
let script = path.join(__dirname, "daily-look.cjs");
if (planted) {
  // --plant puts in its place a program that prints what it was given to read.
  script = path.join(root, "prints-everything.cjs");
  fs.writeFileSync(script, 'const fs=require("fs"),p=require("path");(function w(d){for(const e of fs.readdirSync(d,' +
    '{withFileTypes:true})){const f=p.join(d,e.name);if(e.isDirectory())w(f);else process.stdout.write(fs.readFileSync(f))}})' +
    "(process.env.CLAUDE_CONFIG_DIR);");
}

// The invented secrets, put together here so that none stands in this file.
const PASS = ["Zebra", "Teapot", "9182"].join("");
const MAIL = ["mira.invented", "example.com"].join("@");
const PRIVATE = [root, "quillfolder", "ledgers"].join("/");
const bin = path.join(root, "bin");
for (const dir of [bin, path.join(PRIVATE, PASS, "bin")]) fs.mkdirSync(dir, { recursive: true });
for (const name of ["deploytool", "mysql", "make", "curl", "cat", "wc", "ls", "sudo"]) fs.writeFileSync(path.join(bin, name), "");
fs.writeFileSync(path.join(PRIVATE, PASS, "bin", "deploytool"), "#!/bin/sh\n");
const PIECES = [PASS, "Zebra", "Teapot", "mira", "invented", "example", "quillfolder", "ledgers", "otterclient"];

let box = 0;
function setUp() {
  const home = path.join(root, "box" + ++box);
  const config = path.join(home, "config");
  const project = path.join(home, "my project");
  const sessions = path.join(config, "projects", "-invented-project");
  for (const d of [sessions, project]) fs.mkdirSync(d, { recursive: true });
  return { home, config, project, sessions };
}
const look = (b, args = []) => spawnSync(process.execPath, [script, ...args], {
  cwd: b.project, encoding: "utf8",
  env: { ...process.env, CLAUDE_CONFIG_DIR: b.config, HOME: b.home, USERPROFILE: b.home, PATH: bin },
});

let id = 0;
const stamp = () => new Date(Date.now() - 60000).toISOString();
const use = (name, input) => ({ type: "assistant", timestamp: stamp(), message: { content: [{ type: "tool_use", id: "call" + ++id, name, input }] } });
const result = (content, extra = {}) => ({ type: "user", timestamp: stamp(), ...extra,
  message: { content: [{ type: "tool_result", tool_use_id: "call" + id, is_error: true, content }] } });
const bash = (command) => use("Bash", { command });
const jsonl = (rows) => rows.map((r) => JSON.stringify(r)).join("\n") + "\n";
const put = (file, rows) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, jsonl(rows)); };

console.log("daily-look self-test");

// 1. Secrets in every place a command can hold them.
let b = setUp();
const tricky = [
  "mysql --password " + PASS + " -p" + PASS,
  "DB_PASS=" + PASS + " API_MAIL=" + MAIL + " deploytool run",
  "NOTE=\"a " + PASS + " b\" OTHER='x " + MAIL + "' deploytool",
  "cat > " + PRIVATE + "/a.txt <<'END'\n" + PASS + " " + MAIL + "\nEND\ndeploytool",
  "cat <<-END\n\t" + PASS + "\n\tEND",
  "python3 - <<EOF\nprint('" + PASS + "')\n" + PRIVATE + "\nEOF",
  "node -e \"console.log('" + PASS + "');\n" + PASS + " " + MAIL + "\"",
  "bash -c 'echo ok; " + PASS + "'",
  "\"" + PRIVATE + "/" + PASS + "/bin/deploytool\" --to " + MAIL,
  PRIVATE + "/" + PASS + "/bin/deploytool " + PRIVATE,
  "git -C " + PRIVATE + " status && git commit -m \"for " + MAIL + "\"",
  "git " + PASS,
  "x=$(echo \"" + PASS + "\") deploytool; echo `cat " + PRIVATE + "`",
  "case $x in " + PASS + ") echo hi ;; " + MAIL + ") echo no ;; esac",
  "[[ -n $x && " + PASS + " ]] && deploytool",
  "for f in " + PASS + " " + PRIVATE + "; do cat \"$f\"; done",
  "# " + PASS + " " + MAIL + "\ndeploytool \\\n  " + PASS,
  "echo ${V:-" + PASS + " " + MAIL + "} 2>&1 >" + PRIVATE,
  "echo \"unfinished " + PASS,
  "cat <<NEVER\n" + PASS,
  PASS + " " + MAIL,
  MAIL,
  "$" + "TOOL_" + PASS + " go",
];
const rows = [];
for (let i = 0; i < 3; i++) for (const c of tricky) rows.push(bash(c));
rows.push(use("Read", { file_path: PRIVATE + "/" + PASS }), result("PreToolUse:Read hook error: [node x]: DENIED " + PASS + " " + MAIL));
rows.push(use("mcp__otterclient__send", { to: MAIL }), result("The user doesn't want to proceed with this tool use. " + PASS));
rows.push(bash("ls"), result("Permission to use Bash with command " + PASS + " has been denied."));
rows.push(use("Write", { file_path: PRIVATE }), result("Permission for this action was denied by the Claude Code auto mode classifier. Reason: " + PASS));
rows.push(bash("ls"), result("In new words " + PASS, { toolDenialKind: PASS }));
rows.push(bash("ls"), result("Exit code 1\n" + PASS + " has been denied by the shop"));
put(path.join(b.sessions, "one.jsonl"), rows);
// A helper's file, and the same calls once more, as a resumed session holds them.
put(path.join(b.sessions, "one", "subagents", "agent-a.jsonl"), [bash("make"), bash("make"), bash("make")]);
put(path.join(b.sessions, "two.jsonl"), rows.slice(0, 23));
// Not sessions: a tool result that happens to end in .jsonl.
put(path.join(b.sessions, "one", "tool-results", "saved.jsonl"), [bash("curl"), bash("curl"), bash("curl")]);
put(path.join(b.sessions, "one", "subagents", "workflows", "w1", "journal.jsonl"), [{ type: "started", key: "k" }]);
// An old file is not opened, even when it is broken.
fs.writeFileSync(path.join(b.sessions, "old.jsonl"), "broken " + PASS + "\n");
const longAgo = new Date(Date.now() - 48 * 3600 * 1000);
fs.utimesSync(path.join(b.sessions, "old.jsonl"), longAgo, longAgo);
fs.writeFileSync(path.join(b.project, "CLAUDE.md"), "Rules " + PASS + "\n@" + "notes-" + "otterclient.md\n");
fs.writeFileSync(path.join(b.project, "notes-otterclient.md"), "x".repeat(6000));

let out = look(b);
let all = out.stdout + out.stderr;
for (const piece of PIECES) check("no output holds the planted word " + piece.slice(0, 2) + "... (" + piece.length + " signs)", !all.toLowerCase().includes(piece.toLowerCase()));
const row = (times, text) => new RegExp("^ +" + times + " +" + text.replace(/[()]/g, "\\$&") + "$", "m").test(out.stdout);
check("it ends with 0 when all could be read", out.status === 0);
check("the path of a program is cut to its last part, and calls are counted once", row(24, "deploytool"));
check("git with a folder keeps only its subcommand", row(3, "git status") && row(3, "git commit"));
check("a word that is not on the list is not shown after git", row(3, "git"));
check("a script typed into a call is named as such", row(3, "python3 (script typed into the call)") && row(3, "node (script typed into the call)"));
check("the helper's file is read", row(3, "make"));
check("a .jsonl that is no session is left alone", !/curl/.test(out.stdout));
check("a refusal by a hook", row(1, "Read                a hook said no"));
check("a refusal by the person, on a connector", row(1, "(a connector tool)  the person said no"));
check("a refusal by a rule", row(1, "Bash                a permission rule said no"));
check("a refusal by auto mode", row(1, "Write               auto mode said no"));
check("a refusal in new words is still counted", row(1, "Bash                refused, in words it does not know"));
check("an ordinary error is not a refusal", /not counted as refused: 1$/m.test(out.stdout));
check("what loads at a start is counted, with the file taken in", /6,000 +a file taken in with @/.test(out.stdout) && /Over 5,000/.test(out.stdout));
check("it says how much it read", /^Read 3 of 4 session files, \d+ lines/m.test(out.stdout));

// A password in plain small letters has no shape that gives it away. Here it is
// also the name of a program, so only taking the command apart rightly keeps it
// off the screen.
b = setUp();
const WORD = ["wal", "russ", "ecret"].join("");
const small = [
  "cat <<END\nfirst\n" + WORD + "\nEND",
  "cat <<'END' | wc\nit; " + WORD + "\nEND",
  "python3 -c 'a=1; " + WORD + "'",
  "echo \"a; " + WORD + "\"",
  "# first; " + WORD + "\necho ok",
  "case $x in " + WORD + ") echo ;; esac",
  "[[ -n $x || " + WORD + " ]]",
  "(( 1 && " + WORD + " ))",
  "for " + WORD + " in a b; do echo; done",
  "TOKEN=" + WORD + " ls",
  "echo $(true; " + WORD + ") `true; " + WORD + "`",
  "ls > " + WORD + " 2> " + WORD,
  "> " + WORD,
  "cat <<< " + WORD,
  "ls \\\n" + WORD,
  WORD + "() { ls; }",
  "git -C " + WORD + " status",
  "sudo -u " + WORD + " ls",
  "list=(" + WORD + " b); ls",
  "echo $'\\'; " + WORD + "; ' # '",
  "git commit -m \"$(cat <<'END'\nit's done) \"\n" + WORD + "\n(it's\nEND\n)\"",
  "x=$(cat <<END\na ) b\n" + WORD + "\nEND\n); ls",
];
fs.writeFileSync(path.join(bin, WORD), "");
put(path.join(b.sessions, "a.jsonl"), [0, 1, 2].flatMap(() => [...small.map((c) => bash(c)),
  use("PowerShell", { command: "$x = @'\nit's\n" + WORD + "\nit's\n'@" })]));
out = look(b);
check("a password in small letters stays off the screen, wherever it stood",
  out.status === 0 && /Commands written again/.test(out.stdout) && !(out.stdout + out.stderr).includes(WORD.slice(0, 7)));

fs.rmSync(path.join(bin, WORD));

// The same words where they would be programs, if the command were taken apart
// wrongly, and shapes of the shell that have done so.
b = setUp();
const shapes = [
  "for f in a b; do case $f in one) echo 1;; " + WORD + ") echo 2;; esac; done",
  "if true; then case $f in one) echo 1;; " + WORD + ") echo 2;; esac; fi",
  "f() { case \"$1\" in a) ls;; " + WORD + ") ls;; esac; }; f a",
  "if [[ $u =~ ^(anna|" + WORD + ")$ ]]; then echo; fi",
  "if [[ $u == a || " + WORD + " == $u ]]; then echo; fi",
  "! [[ $u == a || " + WORD + " == $u ]]",
  "x=$(case $m in a) echo 1;; " + WORD + ") echo 2;; esac)",
  "echo \"${x:-\"; " + WORD + " ;\"}\"",
  "ls !(a|" + WORD + ")",
  WORD + " --now",
  "./" + WORD,
];
put(path.join(b.sessions, "a.jsonl"), [0, 1, 2].flatMap(() => shapes.map((c) => bash(c))));
out = look(b);
check("a word that is no program is never shown, whatever shape the command had",
  out.status === 0 && /a name it does not show/.test(out.stdout) && !(out.stdout + out.stderr).includes(WORD.slice(0, 7)));
// The same shapes with the word as a real program: taken apart rightly, it
// still does not show where it is a pattern and not a call.
fs.writeFileSync(path.join(bin, WORD), "");
put(path.join(b.sessions, "a.jsonl"), [0, 1, 2].flatMap(() => shapes.slice(0, 8).map((c) => bash(c))));
out = look(b);
check("a pattern is not taken for a call", /Commands written again/.test(out.stdout) && !out.stdout.includes(WORD.slice(0, 7)));
fs.rmSync(path.join(bin, WORD));

// Your own CLAUDE.md does not switch off AGENTS.md, and a linked folder is read.
b = setUp();
fs.writeFileSync(path.join(b.config, "CLAUDE.md"), "mine\n");
fs.mkdirSync(path.join(b.home, ".claude"));
fs.writeFileSync(path.join(b.project, "AGENTS.md"), "x".repeat(9000));
let linked = true;
try {
  put(path.join(b.home, "elsewhere", "a.jsonl"), [bash("ls"), bash("ls"), bash("ls")]);
  fs.symlinkSync(path.join(b.home, "elsewhere"), path.join(b.config, "projects", "linked"), "junction");
} catch { linked = false; }
out = look({ ...b, project: b.project });
check("AGENTS.md is counted beside your own CLAUDE.md", /9,000 +AGENTS\.md/.test(out.stdout) && /Over 5,000/.test(out.stdout));
if (linked) check("a project folder that is a link is read", /^ +3 +ls$/m.test(out.stdout));
fs.writeFileSync(path.join(b.project, "CLAUDE.md"), "project\n");
check("a CLAUDE.md of the project switches AGENTS.md off", !/AGENTS\.md/.test(look(b).stdout));
// Your own file found again on the way up is still not the project's.
const inHome = setUp();
inHome.config = path.join(inHome.home, ".claude");
inHome.project = path.join(inHome.home, "work");
fs.mkdirSync(path.join(inHome.config, "projects"), { recursive: true });
fs.mkdirSync(inHome.project);
fs.writeFileSync(path.join(inHome.config, "CLAUDE.md"), "mine\n");
fs.writeFileSync(path.join(inHome.project, "AGENTS.md"), "x".repeat(9000));
check("and also when the project lies under your home folder", /9,000 +AGENTS\.md/.test(look(inHome).stdout));

// What Claude Code writes when a deny rule of its own says no, as the kit's
// start sets one up. No kind is written beside it.
b = setUp();
const ruleSays = "<tool_use_error>File is in a directory that is denied by your permission settings.</tool_use_error>";
put(path.join(b.sessions, "a.jsonl"), [
  ...["Read", "Edit", "Write"].flatMap((tool) => [use(tool, { file_path: PRIVATE }), result(ruleSays)]),
  use("Bash", { command: "ls" }), result("touch in '" + PRIVATE + "' needs approval. The path is outside the working directories."),
  use("Glob", {}), result("Access to that place was denied."),
  use("Grep", {}), result("EACCES: permission denied, open " + PRIVATE),
  use("Skill", {}), result("Directory is blocked by your organization."),
  use("Agent", {}), result("This command was blocked because its working directory is network-shaped (invented)."),
]);
out = look(b);
const refusal = (tool, why) => new RegExp("^ +1 +" + tool + " +" + why + "$", "m").test(out.stdout);
for (const tool of ["Read", "Edit", "Write"]) check("a deny rule on " + tool + " is counted as a rule saying no", refusal(tool, "a permission rule said no"));
check("needing approval that was not there is counted", refusal("Bash", "permission was not given"));
check("a refusal in words it has never seen is counted", refusal("Glob", "refused, in words it does not know"));
check("a folder the organisation blocks is a rule saying no", refusal("Skill", "a permission rule said no"));
check("a block for safety is named as that", refusal("Agent", "a built-in safety check said no"));
check("a file the computer itself closes is no refusal", !/^ +1 +Grep /m.test(out.stdout) && /not counted as refused: 1$/m.test(out.stdout));

// A linked rules folder, and a file taken in whose name has a space.
b = setUp();
fs.mkdirSync(path.join(b.home, "shared rules"));
fs.writeFileSync(path.join(b.home, "shared rules", "r.md"), "r".repeat(3000));
fs.mkdirSync(path.join(b.project, ".claude", "rules"), { recursive: true });
fs.mkdirSync(path.join(b.project, "Design Docs"));
fs.writeFileSync(path.join(b.project, "Design Docs", "a.md"), "a".repeat(7000));
fs.writeFileSync(path.join(b.project, "CLAUDE.md"), "@Design\\ Docs/a.md\n");
let joined = true;
try { fs.symlinkSync(path.join(b.home, "shared rules"), path.join(b.project, ".claude", "rules", "shared"), "junction"); } catch { joined = false; }
out = look(b);
check("a file taken in with a space in its name is counted", /7,000 +a file taken in with @/.test(out.stdout));
if (joined) check("a linked rules folder is counted", /3,000 +a rules file of this folder/.test(out.stdout));

// 2. The three different lines, and the codes.
b = setUp();
out = look(b);
check("an empty folder: no session in 24 hours, code 0", out.status === 0 && /no session in 24 hours/.test(out.stdout) && !/UNREADABLE|nothing found: no (command|call)/.test(out.stdout));
put(path.join(b.sessions, "a.jsonl"), [{ type: "user", timestamp: stamp(), message: { content: "hello" } }]);
out = look(b);
check("a quiet session: nothing found", out.status === 0 && /nothing found: no call it knows as refused/.test(out.stdout) && !/no session|UNREADABLE/.test(out.stdout));

fs.writeFileSync(path.join(b.sessions, "a.jsonl"), "{broken\n" + PASS + "\n");
const hourAgo = new Date(Date.now() - 3600 * 1000);
fs.utimesSync(path.join(b.sessions, "a.jsonl"), hourAgo, hourAgo);
out = look(b);
check("a broken file: UNREADABLE with a count, code 1, never nothing found", out.status === 1 &&
  /UNREADABLE \(session files: 1, lines: 2,/.test(out.stdout) && !/nothing found: no (command|call)|no session in/.test(out.stdout) &&
  /no line could be read/.test(out.stdout));
check("a broken line is not shown", !(out.stdout + out.stderr).includes("Zebra"));

put(path.join(b.sessions, "a.jsonl"), [{ kind: "another form" }, { type: "brand-new-row" }]);
out = look(b);
check("a form it does not know: UNREADABLE", out.status === 1 && /UNREADABLE/.test(out.stdout));
put(path.join(b.sessions, "a.jsonl"), [{ type: "assistant", message: { parts: [] } }]);
out = look(b);
check("a row with its content gone: UNREADABLE", out.status === 1 && /UNREADABLE/.test(out.stdout));

// A new form inside a row it knows: a call under another name, a command under another name.
const renamed = (from, to) => jsonl([bash("ls"), bash("ls"), bash("ls"), result("Permission to use Bash has been denied.")]).split(from).join(to);
for (const [what, from, to] of [["a call", '"tool_use"', '"tool_call"'], ["a command", '"command"', '"cmd"'], ["an answer", '"tool_result"', '"tool_answer"'], ["a row", '"type":"assistant"', '"type":"model"'],
  ["a person's row", '"type":"user"', '"type":"human"'], ["the name of a call", '"name"', '"tool"'], ["the mark of an error", '"is_error"', '"failed"'], ["the command tool", '"Bash"', '"Shell"']]) {
  fs.writeFileSync(path.join(b.sessions, "a.jsonl"), renamed(from, to));
  out = look(b);
  check(what + " in a form it does not know: UNREADABLE, code 1, never nothing found", out.status === 1 && /UNREADABLE/.test(out.stdout) && !/nothing found: no (command|call)/.test(out.stdout));
}
fs.writeFileSync(path.join(b.sessions, "a.jsonl"), renamed('"none of this"', ""));
out = look(b);
check("and the same rows in the form it knows are read", out.status === 0 && /^ +3 +ls$/m.test(out.stdout));

put(path.join(b.sessions, "a.jsonl"), [bash("ls"), bash("ls"), bash("ls"), { type: "a-copy", message: { role: "user", content: [] } }]);
out = look(b);
check("a copy of a message, without a time, is no new form", out.status === 0 && /^ +3 +ls$/m.test(out.stdout));

// A document called by its path is no program, also when the computer would let it run.
const paper = path.join(b.project, "otterclient.pdf");
fs.writeFileSync(paper, "%PDF-1.7 invented\n");
fs.chmodSync(paper, 0o755);
fs.writeFileSync(path.join(b.project, "report.sh"), "echo\n");
put(path.join(b.sessions, "a.jsonl"), [0, 1, 2].flatMap(() => [bash("./otterclient.pdf"), bash(paper), bash("./report.sh")]));
out = look(b);
check("a document called by its path is not shown, a script is", !/otterclient/.test(out.stdout) && /^ +3 +report\.sh$/m.test(out.stdout) && /a name it does not show/.test(out.stdout));

fs.writeFileSync(path.join(b.sessions, "a.jsonl"), jsonl([bash("ls")]) + "{\"type\":\"assis");
out = look(b);
check("a half written last line of a running session is not called broken", out.status === 0 && /Still being written/.test(out.stdout));

out = look({ ...b, config: path.join(b.home, "not there") });
check("a folder that is not there: UNREADABLE, code 2", out.status === 2 && /UNREADABLE/.test(out.stdout));

if (process.platform === "win32" || (process.getuid && process.getuid() === 0)) {
  console.log("  skip  no right to read: this account can read everything, or Windows");
} else {
  b = setUp();
  put(path.join(b.sessions, "a.jsonl"), [bash("ls")]);
  fs.chmodSync(path.join(b.sessions, "a.jsonl"), 0);
  out = look(b);
  check("a file it may not read: UNREADABLE, code 1", out.status === 1 && /UNREADABLE \(session files: 1,/.test(out.stdout));
  fs.chmodSync(path.join(b.config, "projects"), 0);
  out = look(b);
  check("a folder it may not read: UNREADABLE, never zero", out.status === 1 && /UNREADABLE: no line could be read/.test(out.stdout));
  fs.chmodSync(b.config, 0);
  out = look(b);
  check("a whole folder closed: code 2", out.status === 2 && /UNREADABLE/.test(out.stdout));
  fs.chmodSync(b.config, 0o755);
  fs.chmodSync(path.join(b.config, "projects"), 0o755);
}

// 3. It only reads.
b = setUp();
put(path.join(b.sessions, "a.jsonl"), [bash("ls")]);
const all_ = () => fs.readdirSync(b.home, { recursive: true }).sort().map((f) => f + " " + fs.statSync(path.join(b.home, f)).mtimeMs).join("\n");
const before = all_();
out = look(b);
check("no file is written or changed", all_() === before && /^Read 1 of 1/m.test(out.stdout));
check("--help explains and ends with 0", /three short tables/.test(look(b, ["--help"]).stdout));
check("a word it does not know ends with 2", look(b, ["--sned"]).status === 2);

fs.rmSync(root, { recursive: true, force: true });
if (planted) console.log("This run had a planted fault, so it must FAIL.");
console.log("daily-look" + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
process.exit(failed ? 1 : 0);
