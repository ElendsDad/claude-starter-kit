// At the start and after a shortening: show Claude the keep file again.
// What this prints is added to what Claude reads.
const fs = require("fs");
const path = require("path");

const project = process.env.CLAUDE_PROJECT_DIR || path.resolve(__dirname, "..", "..");
const CAP = 2700; // what the keep file should stay under
const LIMIT = 8000; // the most this prints; Claude Code cuts hook output at 10,000

try {
  const text = fs.readFileSync(path.join(project, "KEEP.md"), "utf8");
  let out = "This is KEEP.md, the list of open work. Read it before you go on.\n\n" + text.slice(0, LIMIT);
  if (text.length > CAP) out += "\n\nKEEP.md is over " + CAP + " characters. Trim it.";
  if (text.length > LIMIT) out += " Only the first part is shown here; open the file.";
  process.stdout.write(out + "\n");
} catch (err) {
  if (err.code === "ENOENT") process.stdout.write("There is no KEEP.md in this project yet.\n");
  else process.stdout.write("KEEP.md could not be read: " + err.message + "\n");
}
