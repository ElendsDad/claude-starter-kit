// Self-test of the private folder guard:  node private-guard.selftest.cjs
// With --plant it must FAIL.
const fs = require("fs");
const path = require("path");
const t = require("./selftest-lib.cjs");

console.log("private-guard self-test");
const hook = t.switchedOn("PreToolUse", "private-guard.cjs");
if (!hook) t.finish("private-guard");
t.check("a failing guard blocks the call (onFailure is block)", hook.onFailure === "block");
t.check("the guard sees every tool (matcher is *)", hook.matcher === "*" || !hook.matcher);
t.claudeVersion("2.1.295");

const box = t.sandbox();
const P = box.project;
const secret = path.join(P, "secret papers");
for (const dir of [secret, path.join(P, "open"), path.join(box.home, "diary")]) fs.mkdirSync(dir);
fs.writeFileSync(path.join(secret, "a.txt"), "invented\n");
const listFile = path.join(P, ".claude", "private-folders.txt");
const HOME_SIGN = "~";
fs.writeFileSync(listFile, "# test list\nsecret papers\n" + HOME_SIGN + "/diary\n");
let linked = true;
try { fs.symlinkSync(secret, path.join(P, "shortcut"), "junction"); } catch { linked = false; }

const call = (tool_name, tool_input) => ({ hook_event_name: "PreToolUse", cwd: P, tool_name, tool_input });
const read = (file_path) => call("Read", { file_path });
const bash = (command) => call("Bash", { command });
const refused = (what, input) => t.check("refuses " + what, t.run(hook, box, input).status === 2);
const allowed = (what, input) => t.check("allows " + what, t.run(hook, box, input).status === 0);

refused("reading a private file", read(path.join(secret, "a.txt")));
refused("writing a new file there", call("Write", { file_path: path.join(secret, "new.txt"), content: "x" }));
refused("the same folder in other upper and lower case", read(path.join(P, "Secret Papers", "a.txt")));
refused("a way round with ..", read(P + "/open/../secret papers/a.txt"));
if (linked) refused("a link that leads in", read(path.join(P, "shortcut", "a.txt")));
else console.log("  skip  this computer would not make a link");
refused("a folder written with the home sign", bash("cat " + HOME_SIGN + "/diary/page.txt"));
refused("a command that names the folder", bash("cat \"secret papers/a.txt\""));
refused("the name with a backslash before the space", bash("ls secret\\ papers"));
refused("cd into the folder", bash("cd 'secret papers' && cat a.txt"));
refused("a wildcard that matches it", bash("cat sec*/a.txt"));
if (linked) refused("a command through the link", bash("cat shortcut/a.txt"));
refused("a PowerShell command that names it", call("PowerShell", { command: "Get-Content '.\\secret papers\\a.txt'" }));
refused("a content search of the folder", call("Grep", { pattern: "x", path: secret }));
refused("a content search from above it", call("Grep", { pattern: "x" }));
refused("a file pattern that walks into it", call("Glob", { pattern: "**/*.txt" }));
refused("another tool given the path", call("mcp__files__read", { path: path.join(secret, "a.txt") }));
refused("a wildcard with a class of letters", bash("cat [[:alpha:]]ecret*/a.txt"));
refused("a wildcard with a letter written as a class", bash("cat [[=s=]]ecret*/a.txt"));
const files = (tool, input) => call("mcp__files__" + tool, input);
refused("a connector that draws the tree from above", files("directory_tree", { path: P }));
refused("a connector that searches from above", files("search_files", { path: ".", pattern: "a" }));
refused("a file address with a computer's name in it", files("read", { uri: "file://localhost" + (secret[0] === "/" ? "" : "/") + secret + "/a.txt" }));
refused("a file address with codes for signs", files("read", { uri: "file://" + (secret[0] === "/" ? "" : "/") + secret.split(" ").join("%20") + "/a.txt" }));
refused("a connector path with a wildcard", files("read", { path: path.join(P, "sec*", "a.txt") }));
refused("a connector path with a space and a quote in front", files("read", { path: " \"" + path.join(secret, "a.txt") }));
refused("a very long connector path", files("read", { path: P + "/open/..".repeat(700) + "/secret papers/a.txt" }));
refused("a path in braces with a slash in it", bash("cat {open/b.txt,sec*/a.txt}"));
refused("a variable with braces inside braces", bash("cat {open/b.txt,$" + "{PWD}/sec*/a.txt}"));
refused("braces inside braces", bash("cat ./{open/{b,c}.txt,{x,sec*}/a.txt}"));
refused("a file pattern with the folder in braces", call("Glob", { pattern: "{open/b.txt,secret papers/a.txt}" }));
refused("a connector path with the folder in braces", files("read", { path: "{open/b.txt,secret papers/a.txt}" }));
refused("a class of letters after a lone [", bash("echo x[ ; cat [[=s=]]ecret*/a.txt"));
refused("a wildcard after ~+", bash("cat " + HOME_SIGN + "+/sec*/a.txt"));
const up = path.join(P, "open", "up");
if (linked) {
  fs.symlinkSync(P, up, "junction");
  refused("a wildcard behind a link", bash("cat open/up/sec*/a.txt"));
}
for (const odd of ["100%", "%E9"]) refused("a file address with a code for a space beside " + odd,
  files("read", { uri: "file://" + (secret[0] === "/" ? "" : "/") + secret.split(" ").join("%20") + "/" + odd + ".txt" }));
for (const name of ["locate_files", "query_files", "search_files__v2"]) refused("a connector called " + name + " from above", files(name, { path: P }));

// No text may make the guard slow. A guard that runs out of time guards nothing.
const slow = [];
const time = (what, input) => {
  const start = Date.now();
  t.run(hook, box, input);
  if (Date.now() - start > 5000) slow.push(what);
};
for (const sign of ["*", "?", "*a", "[", "[:", "{", "{a,", "{a,b}", "}", "%", "%20", "/", "../", "#", " ", "\"", "~", "a/"]) {
  const row = (size) => sign.repeat(Math.floor(size / sign.length));
  time("a long text of " + sign, files("write", { path: path.join(P, "open", "n.md"), file_text: "x" + row(60000) + "\nx" }));
  time("a short text of " + sign, files("write", { path: path.join(P, "open", "n.md"), file_text: row(3900) + " Title" }));
  time("a command with " + sign, bash("echo x" + row(60000) + " x"));
}
t.check("answers within five seconds, whatever row of signs a text holds" + (slow.length ? ", but not " + slow.join("; ") : ""), !slow.length);
allowed("a connector that writes a title in stars", files("write", { path: path.join(P, "open", "n.md"), file_text: "*".repeat(14) + " Title" }));
allowed("a connector in an open folder", files("search_files", { path: path.join(P, "open"), pattern: "a" }));
allowed("a connector that only lists the folder above", files("list_directory", { path: P }));
allowed("a long text for a connector", files("write", { path: path.join(P, "open", "n.md"), file_text: "a/b secret papers\n".repeat(2000) }));
allowed("reading an open file", read(path.join(P, "open", "b.txt")));
allowed("an ordinary command", bash("ls open && git status"));
allowed("a search of an open folder", call("Grep", { pattern: "secret", path: path.join(P, "open") }));
allowed("writing a text that mentions the folder", call("Write", { file_path: path.join(P, "open", "n.md"), content: "secret papers" }));
refused("when the call cannot be read", "not json");
fs.writeFileSync(listFile, "secret papers/**\n");
refused("everything when a list line is not a plain folder path", bash("ls open"));
fs.writeFileSync(listFile, "caf\u00e9\n");
refused("an accented name stored the other way", read(path.join(P, "cafe\u0301", "a.txt")));
fs.writeFileSync(listFile, "# test list\nsecret papers\n" + HOME_SIGN + "/diary\n");

// What it cannot stop. These are let through today; README.md says so.
allowed("(a known gap) a search from above that names nothing", bash("grep -r invented ."));
allowed("(a known gap) a connector that is given no path", files("search_files", { pattern: "invented" }));
if (linked) allowed("(a known gap) a wildcard that stands for a link", bash("cat open/u*/sec*/a.txt"));
allowed("(a known gap) a name put together from pieces", bash("d=sec; cat \"${d}ret papers/a.txt\""));

// Names of private folders belong in no file that is made for sharing. These are the
// shared files the kit writes, and what else lies in .claude. The files START-HERE.md
// tells you not to share are left out. Prints file names only, never the text.
const OWN = ["private-folders.txt", "settings.local.json", "keep-backups", "kit-undo", "hooks"];
function sharedFilesNaming(projectDir, names) {
  const found = [];
  const look = (file) => {
    let text;
    try { text = fs.readFileSync(file, "utf8").toLowerCase(); } catch { return; }
    for (const name of names) {
      const rx = new RegExp("(^|[^\\p{L}\\p{N}_-])" + name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?![\\p{L}\\p{N}_-])", "u");
      if (rx.test(text)) { found.push(path.relative(projectDir, file)); return; }
    }
  };
  const walk = (dir) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      if (dir === path.join(projectDir, ".claude") && OWN.includes(e.name)) continue;
      if (e.isDirectory()) walk(path.join(dir, e.name));
      else if (e.isFile()) look(path.join(dir, e.name));
    }
  };
  look(path.join(projectDir, "CLAUDE.md"));
  walk(path.join(projectDir, ".claude"));
  return found;
}
fs.writeFileSync(path.join(P, "CLAUDE.md"), "- Private folders, never open them: the list is in .claude/private-folders.txt\n");
fs.writeFileSync(path.join(P, ".claude", "settings.json"), "{}\n");
fs.writeFileSync(path.join(P, ".claude", "settings.local.json"), '{"permissions":{"deny":["Read(./secret papers/**)"]}}\n');
t.check("a clean project names no private folder in a shared file", sharedFilesNaming(P, ["secret papers", "diary"]).length === 0);
fs.writeFileSync(path.join(P, ".claude", "settings.json"), '{"permissions":{"deny":["Read(./Secret Papers/**)"]}}\n');
fs.appendFileSync(path.join(P, "CLAUDE.md"), "- Never open diary.\n");
t.check("a private name in CLAUDE.md or settings.json is found", sharedFilesNaming(P, ["secret papers", "diary"]).length === 2);

fs.rmSync(listFile);
refused("everything when the list is gone", bash("ls open"));

// Your own list, checked against your own project. Nothing is opened.
const mine = path.join(t.claudeDir, "private-folders.txt");
const lines = fs.existsSync(mine) ? fs.readFileSync(mine, "utf8").split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")) : null;
t.check("your private-folders.txt is there", lines !== null);
if (lines && !lines.length) console.log("  note  your list is empty, so nothing is private yet");
// A line inside the project is tried in the throwaway project, so relative lines
// mean the same there. A full path is tried as it is. A second folder that is on
// no list must be let through, or the refusal would prove nothing.
if (lines && lines.length) {
  fs.copyFileSync(mine, listFile);
  allowed("a folder that is not on your list", read(path.join(P, "open", "b.txt")));
}
for (const line of lines || []) {
  const home = require("os").homedir();
  const folder = line.startsWith(HOME_SIGN) ? home + line.slice(1) : path.resolve(P, line);
  const out = t.run(hook, { ...box, home }, read(path.join(folder, "kit-check.txt")));
  t.check("refuses your folder " + line, out.status === 2);
  // A typing mistake would be "refused" above and still protect nothing.
  const real = line.startsWith(HOME_SIGN) ? folder : path.resolve(t.claudeDir, "..", line);
  t.check("your folder " + line + " is there", fs.existsSync(real) && fs.statSync(real).isDirectory());
}
const ownNames = (lines || []).map((l) => l.split(/[\\/]+/).filter(Boolean).pop()).filter((n) => n && n !== HOME_SIGN);
const telling = sharedFilesNaming(path.resolve(t.claudeDir, ".."), ownNames);
t.check("no shared file names your private folders" + (telling.length ? ": take the name out of " + telling.join(", ") : ""), !telling.length);
t.finish("private-guard", box);
