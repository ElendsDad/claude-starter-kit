// Before the conversation is shortened: keep a dated copy of KEEP.md.
// The file stays on disk anyway. The copy is for the day a rewrite loses a line.
// This hook must never stop the shortening, so it never exits with 2.
const fs = require("fs");
const path = require("path");

const project = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, "..", "..");
const keep = path.join(project, "KEEP.md");
const shelf = path.join(__dirname, "..", "keep-backups");

try {
  if (!fs.existsSync(keep)) {
    process.stderr.write("keep-save: there is no KEEP.md, so there is no copy.\n");
  } else {
    fs.mkdirSync(shelf, { recursive: true });
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    fs.copyFileSync(keep, path.join(shelf, "KEEP-" + stamp + ".md"));
    const old = fs.readdirSync(shelf).filter((n) => /^KEEP-.*\.md$/.test(n)).sort().slice(0, -20);
    for (const name of old) fs.unlinkSync(path.join(shelf, name));
  }
} catch (err) {
  process.stderr.write("keep-save failed: " + err.message + "\n");
  process.exit(1);
}
