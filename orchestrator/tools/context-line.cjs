// The status line: how full the conversation is, and how much of the allowance
// is used. Claude Code runs it and gives it the numbers on standard input.
// One short line out, and one line in state/context.jsonl when a number changes.
const fs = require("fs");
const path = require("path");

const HELP = `context-line.cjs is a status line for Claude Code: it shows how full the conversation is.
It also shows the 5-hour and weekly allowance, where Claude Code gives them to a status line.
It adds a line to state/context.jsonl when a number changes. --desk FOLDER picks the desk.
It never sends anything, and it writes no other file. A number it was not given is "?", never 0.
Set it in .claude/settings.local.json as statusLine, type command: node "/full/path/to/tools/context-line.cjs"`;

function main(argv) {
  if (argv.includes("--help")) { console.log(HELP); return 0; }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(0, "utf8"));
    if (!data || typeof data !== "object") throw new Error("not an object");
  } catch { console.log("context UNREADABLE"); return 2; }

  const num = (v) => typeof v === "number" && isFinite(v) && v >= 0 ? Math.round(v) : null;
  const percent = num((data.context_window || {}).used_percentage);
  const limits = data.rate_limits || {};
  const fiveHour = num((limits.five_hour || {}).used_percentage);
  const week = num((limits.seven_day || {}).used_percentage);

  const parts = ["context " + (percent === null ? "?" : percent + "%")];
  if (fiveHour !== null) parts.push("5 hours " + fiveHour + "%");
  if (week !== null) parts.push("week " + week + "%");
  if (percent >= 90) parts.push("hand over now");
  else if (percent >= 70) parts.push("finish this item, then write the card");

  const i = argv.indexOf("--desk");
  const desk = path.resolve((i >= 0 && argv[i + 1]) || (data.workspace || {}).project_dir || data.cwd || ".");
  const session = String(data.session_id || "");
  try {
    const file = path.join(desk, "state", "context.jsonl");
    let last = null, text = "";
    if (fs.existsSync(file)) {
      text = fs.readFileSync(file, "utf8");
      for (const line of text.split("\n").reverse()) {
        try { const row = JSON.parse(line); if (row.session === session) { last = row; break; } } catch { /* a cut line */ }
      }
    }
    const changed = last
      ? last.percent !== percent || last.fiveHour !== fiveHour || last.week !== week
      : percent !== null || fiveHour !== null || week !== null;
    if (changed) {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const d = new Date(), two = (n) => String(n).padStart(2, "0"), off = -d.getTimezoneOffset();
      const time = d.getFullYear() + "-" + two(d.getMonth() + 1) + "-" + two(d.getDate()) + "T" + two(d.getHours()) + ":" +
        two(d.getMinutes()) + ":" + two(d.getSeconds()) + (off < 0 ? "-" : "+") + two(Math.floor(Math.abs(off) / 60)) + ":" + two(Math.abs(off) % 60);
      // One write, because Claude Code may stop this program at any moment.
      // A line that was cut off has no end: give it one, so it does not swallow this one.
      fs.appendFileSync(file, (text && !text.endsWith("\n") ? "\n" : "") + JSON.stringify({ time, session, percent, fiveHour, week }) + "\n");
    }
  } catch { parts.push("(not saved)"); }
  console.log(parts.join(" | "));
  return 0;
}

process.exitCode = main(process.argv.slice(2));
