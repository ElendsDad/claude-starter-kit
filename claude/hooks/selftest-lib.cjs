// Shared by the three self-tests. Each test runs the hook the way
// settings.json says to run it, in a throwaway project.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawnSync } = require("child_process");

const claudeDir = path.resolve(__dirname, "..");
const planted = process.argv.includes("--plant");
let failed = 0;

function check(what, ok) {
  if (!ok) failed++;
  console.log((ok ? "  ok    " : "  FAIL  ") + what);
}

// The entry in settings.json that runs this script, or null.
function wiring(event, script) {
  try {
    const settings = JSON.parse(fs.readFileSync(path.join(claudeDir, "settings.json"), "utf8"));
    if (settings.disableAllHooks) return null;
    for (const group of (settings.hooks || {})[event] || []) {
      for (const hook of group.hooks || []) {
        if ((hook.args || []).some((a) => a.endsWith("/" + script))) return { matcher: group.matcher, ...hook };
      }
    }
  } catch (err) {
    console.log("  note  settings.json cannot be read: " + err.message);
  }
  return null;
}

// A project with a space in its name, holding a copy of the hooks.
function sandbox() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "kit check ")));
  const project = path.join(root, "my project");
  const home = path.join(root, "home");
  fs.mkdirSync(path.join(project, ".claude", "hooks"), { recursive: true });
  fs.mkdirSync(home);
  for (const name of fs.readdirSync(__dirname)) {
    fs.copyFileSync(path.join(__dirname, name), path.join(project, ".claude", "hooks", name));
  }
  return { root, project, home };
}

function run(hook, box, input, projectDir = box.project) {
  const args = hook.args.map((a) => a.split("${CLAUDE_PROJECT_DIR}").join(projectDir));
  // --plant puts a hook that does nothing in place of the real one.
  if (planted) args[0] = path.join(box.root, "does-nothing.cjs");
  if (planted) fs.writeFileSync(args[0], "");
  return spawnSync(hook.command, args, {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
    env: { ...process.env, CLAUDE_PROJECT_DIR: projectDir, HOME: box.home, USERPROFILE: box.home },
  });
}

// Is the hook switched on, is its program there, does its script exist?
function switchedOn(event, script) {
  const hook = wiring(event, script);
  check("settings.json runs " + script + " on " + event, Boolean(hook));
  if (!hook) return null;
  const there = spawnSync(hook.command, ["--version"], { encoding: "utf8" });
  check("the program \"" + hook.command + "\" can be started", !there.error && there.status === 0);
  check(script + " is in the hooks folder", fs.existsSync(path.join(__dirname, script)));
  return hook;
}

function claudeVersion(need) {
  const out = spawnSync("claude", ["--version"], { encoding: "utf8", shell: process.platform === "win32" });
  const found = /(\d+)\.(\d+)\.(\d+)/.exec(out.stdout || "");
  if (!found) return console.log("  note  claude is not on this path. Check that it is " + need + " or later.");
  const have = found.slice(1).map(Number);
  const want = need.split(".").map(Number);
  const at = have.findIndex((n, i) => n !== want[i]);
  check("Claude Code " + found[0] + " is " + need + " or later", at < 0 || have[at] > want[at]);
}

function finish(name, box) {
  if (box) fs.rmSync(box.root, { recursive: true, force: true });
  if (planted) console.log("This run had a planted fault, so it must FAIL.");
  console.log(name + (failed ? ": FAIL, " + failed + " check(s) red" : ": PASS"));
  process.exit(failed ? 1 : 0);
}

module.exports = { claudeDir, check, sandbox, run, switchedOn, claudeVersion, finish };
