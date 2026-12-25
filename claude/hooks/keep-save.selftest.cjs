// Self-test of the copy before a shortening:  node keep-save.selftest.cjs
// With --plant it must FAIL.
const fs = require("fs");
const path = require("path");
const t = require("./selftest-lib.cjs");

console.log("keep-save self-test");
const hook = t.switchedOn("PreCompact", "keep-save.cjs");
if (!hook) t.finish("keep-save");

const box = t.sandbox();
const shelf = path.join(box.project, ".claude", "keep-backups");
const input = { hook_event_name: "PreCompact", cwd: box.project, trigger: "auto", custom_instructions: null };
const copies = () => (fs.existsSync(shelf) ? fs.readdirSync(shelf) : []);

let out = t.run(hook, box, input);
t.check("with no KEEP.md it lets the shortening happen", out.status === 0);
fs.writeFileSync(path.join(box.project, "KEEP.md"), "OPEN: the invented bakery page\n");
out = t.run(hook, box, input);
t.check("it ends well and prints nothing", out.status === 0 && out.stdout === "");
t.check("one copy is on the shelf", copies().length === 1);
t.check("the copy says what KEEP.md says",
  copies().length === 1 && fs.readFileSync(path.join(shelf, copies()[0]), "utf8").includes("invented bakery"));
fs.mkdirSync(shelf, { recursive: true });
for (let i = 0; i < 25; i++) fs.writeFileSync(path.join(shelf, "KEEP-2000-01-" + String(i).padStart(2, "0") + ".md"), "old");
t.run(hook, box, input);
t.check("only the newest 20 copies stay", copies().length === 20);
t.finish("keep-save", box);
