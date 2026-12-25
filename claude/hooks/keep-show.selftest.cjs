// Self-test of showing the keep file again:  node keep-show.selftest.cjs
// With --plant it must FAIL.
const fs = require("fs");
const path = require("path");
const t = require("./selftest-lib.cjs");

console.log("keep-show self-test");
const hook = t.switchedOn("SessionStart", "keep-show.cjs");
if (!hook) t.finish("keep-show");
t.check("it runs at every kind of start (no matcher)", !hook.matcher || hook.matcher === "*");

const box = t.sandbox();
const keep = path.join(box.project, "KEEP.md");
const start = (source) => ({ hook_event_name: "SessionStart", cwd: box.project, source });

let out = t.run(hook, box, start("startup"));
t.check("with no KEEP.md it says so", out.status === 0 && /no KEEP\.md/.test(out.stdout));
fs.writeFileSync(keep, "OPEN: the invented bakery page\n");
for (const source of ["startup", "compact"]) {
  out = t.run(hook, box, start(source));
  t.check("shows KEEP.md after " + source, out.status === 0 && out.stdout.includes("invented bakery"));
}
fs.writeFileSync(keep, "x".repeat(20000));
out = t.run(hook, box, start("compact"));
t.check("a file that grew too long is cut and named", out.stdout.length < 10000 && /over 2700/.test(out.stdout));
t.finish("keep-show", box);
