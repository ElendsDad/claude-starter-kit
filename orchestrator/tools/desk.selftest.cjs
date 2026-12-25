// Tries desk.cjs in a throwaway folder. Run it: node desk.selftest.cjs
// With --plant it breaks a copy of the program on purpose, and must then fail.
const fs = require("fs");
const os = require("os");
const path = require("path");
const { spawn, spawnSync } = require("child_process");

const planted = process.argv.includes("--plant");
const root = fs.mkdtempSync(path.join(os.tmpdir(), "desk check "));
let program = path.join(__dirname, "desk.cjs");
let failed = 0;

// Each pair: a line of the program, and the fault put in its place.
const FAULTS = [
  ["locked(() => {\n    change[cmd]();", "((w) => w())(() => {\n    change[cmd]();"],
  ["if (proof.length < 15 || proof.split(\" \").length < 3) refuse(", "if (false) refuse("],
  ["if (words && words !== named.words) refuse(", "if (false) refuse("],
  ["const cell = (s) => s.replace(/\\|/g, \"\\\\|\")", "const cell = (s) => s"],
  ["} catch (e) { bad.push(", "} catch (e) { void ("],
  ["console.log(\"COULD NOT DO IT: \" + e.message); process.exitCode = 2;", "process.exitCode = 0;"],
  ["if (others.length) console.log(", "if (false) console.log("],
  ["if (me() && reader === me() && !opt[\"old-gone\"])", "if (false)"],
  ["if (unnamed.length) refuse(\"The files have open orders", "if (false) refuse(\"The files have open orders"],
  ["&& !/^(19|20)\\d\\d-(0[1-9]|1[0-2])[-.]/.test(e.name)", ""],
  ["bad.push({ id: \"\", where: dir", "void ({ id: \"\", where: dir"],
  ["else odd.push(i + 1);", ""],
  ["if (broken) console.log(", "if (false) console.log("],
  ["if (state.broken) bad.push(", "if (false) bad.push("],
  ["if (extra.length || !text.startsWith(\"## \"))", "if (false)"],
  ["...all.bad.map(", "...[].map("],
  ["if (above) bad.push(", "if (false) bad.push("],
  ["return above + second;", "return above;"],
  ["(unsure ? (wait.length", "(false ? (wait.length"],
  ["|| name === \"README.md\" ||", "||"],
  ["&& !two_ && !missing.length)", "&& !two_)"],
  ["console.log(\"Read \" + o.file", "console.log(\"Read orders/\" + o.name"],
  ["else if (![...VALUES, ...FILES].includes(k)) refuse(", "else if (false) refuse("],
  ["if (rest.length > (", "if (false && rest.length > ("],
  ["fs.rmSync(path.resolve(opt[f]), { force: true });", ""],
  ["(?=\\\\n|$)([", "\\\\n(["],
  ["const words = said.trim() ?", "const words = said ?"],
  ["if (unread) refuse(", "if (false) refuse("],
];
if (planted) {
  let text = fs.readFileSync(program, "utf8").replace(/\r\n/g, "\n");
  for (const [good, fault] of FAULTS) {
    if (!text.includes(good)) {
      console.log("PLANT BROKEN: the program no longer has this line: " + good);
      process.exit(0); // --plant must fail, so a broken plant shows
    }
    text = text.split(good).join(fault);
  }
  program = path.join(root, "desk.cjs");
  fs.writeFileSync(program, text);
}

function check(what, ok) {
  if (!ok) failed++;
  console.log((ok ? "  ok    " : "  FAIL  ") + what);
}
let n = 0;
function desk() {
  const dir = path.join(root, "my desk " + ++n);
  fs.mkdirSync(dir);
  return dir;
}
const env = (who) => ({ ...process.env, CLAUDE_CODE_SESSION_ID: who });
function run(dir, args, input, who = "first000") {
  const r = spawnSync(process.execPath, [program, ...args], { cwd: dir, input: input || "", encoding: "utf8", env: env(who) });
  return { code: r.status, out: r.stdout + r.stderr };
}
const read = (dir, file) => fs.readFileSync(path.join(dir, file), "utf8");
const list = (dir, sub) => { try { return fs.readdirSync(path.join(dir, sub)).sort(); } catch { return []; } };
const order = (dir, title) => run(dir, ["new", "order", "--title", title, "--text-file", "-"], "GOAL: " + title);
const card = "## Now\nthe flyer\n## Limits\nspend nothing\n## On hold and why\nnothing\n## Promised\nnothing\n";
const back = (orders) => "Next step: look at it\nOpen orders: " + orders + "\nLimits: spend nothing\nWaits for you: nothing\n";

// An early end must never look like a pass.
process.exitCode = 1;
async function main() {
  console.log("Numbers, when sessions ask at once");
  let d = desk();
  const many = await Promise.all(Array.from({ length: 12 }, (_, i) => new Promise((done) => {
    const p = spawn(process.execPath, [program, "new", "order", "--title", "job " + i, "--text-file", "-"], { cwd: d, env: env("first000") });
    p.stdin.end("GOAL: " + i);
    p.on("close", done);
  })));
  const numbers = list(d, "orders").map((f) => f.slice(0, 4));
  check("twelve at once all end well", many.every((c) => c === 0));
  check("twelve orders, twelve numbers", numbers.length === 12 && new Set(numbers).size === 12);

  d = desk();
  fs.mkdirSync(path.join(d, "state", "desk.lock"), { recursive: true });
  const held = spawn(process.execPath, [program, "new", "order", "--title", "waits", "--text-file", "-"], { cwd: d, env: env("first000") });
  const ended = new Promise((done) => held.on("close", done));
  held.stdin.end("GOAL: wait");
  await new Promise((done) => setTimeout(done, 2000));
  check("a change waits while another one holds the desk", list(d, "orders").length === 0);
  fs.rmdirSync(path.join(d, "state", "desk.lock"));
  await ended;
  check("and goes on when the desk is free", list(d, "orders").length === 1);
  fs.mkdirSync(path.join(d, "state", "desk.lock"));
  const old = new Date(Date.now() - 3600000);
  fs.utimesSync(path.join(d, "state", "desk.lock"), old, old);
  check("a lock left by a dead program is taken away", order(d, "after a crash").code === 0);

  d = desk();
  fs.mkdirSync(path.join(d, "archive", "2030"), { recursive: true });
  fs.writeFileSync(path.join(d, "archive", "2030", "0041-old.md"), "old");
  order(d, "next one");
  check("archived numbers are not used again", list(d, "orders")[0] === "0042-next-one.md");

  d = desk();
  spawnSync(process.execPath, [program, "new", "order", "--title", "in another zone", "--text-file", "-"],
    { cwd: d, input: "GOAL: x", env: { ...env("first000"), TZ: "Asia/Kolkata" } });
  check("a time is local time with its distance from UTC", /^created: \d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\+05:30$/m.test(read(d, "orders/" + list(d, "orders")[0])));
  d = desk();
  run(d, ["card", "--from", "one\nstate: taken", "--text-file", "-"], card);
  check("a sender with a line break stays on one head line", read(d, "handover/0001-handover.md").includes("\nfrom: one state: taken\n"));

  console.log("Words with a |, quotes, a line break and an accent");
  d = desk();
  const words = "Use \"Café\" | not the blue one\nand say crème brûlée";
  let r = run(d, ["decide", "--words-file", "-", "--reading", "the café | name"], words + "\n");
  const row = read(d, "RULINGS.md").split("\n").find((l) => l.includes("brûlée")) || "";
  check("the ruling is one row, word for word", r.code === 0 &&
    row.includes("\"Use \"Café\" \\| not the blue one<br>and say crème brûlée\"") && row.split(/(?<!\\)\|/).length === 5);
  r = run(d, ["new", "order", "--title", "A \"café\" | sign\nsecond line", "--text-file", "-"], "GOAL: line one\nline two");
  check("a title with a line break stays on one head line", read(d, "orders/" + list(d, "orders")[0]).includes("title: A \"café\" | sign second line\n"));

  console.log("A ruling that stands");
  const time = row.split("|")[1].trim();
  const before = read(d, "RULINGS.md");
  r = run(d, ["decide", "something else", "--at", time, "--reading", "x"]);
  check("other words at the same time are refused, and nothing changes", r.code === 1 && read(d, "RULINGS.md") === before);
  r = run(d, ["decide", "--at", time, "--reading", "a better reading"]);
  check("our reading may change, the words stay", read(d, "RULINGS.md").includes("a better reading") && read(d, "RULINGS.md").includes("not the blue one"));
  run(d, ["decide", "one", "--reading", "a"]);
  run(d, ["decide", "two", "--reading", "b"]);
  const times = read(d, "RULINGS.md").split("\n").filter((l) => /^\| \d/.test(l)).map((l) => l.split("|")[1].trim());
  check("two rulings never share a time", new Set(times).size === times.length && times.length === 3);
  run(d, ["decide", "two", "--reading", "b"]);
  check("pressed twice, a word is written once", read(d, "RULINGS.md").split("\"two\"").length === 2);
  d = desk();
  const oldRows = "# Rulings\r\n\r\n| Time | Said | Our reading |\r\n| --- | --- | --- |\r\n| Example: Fri 9:05 AM | \"x\" | y |\r\n| Fri 9:05 AM | \"use the blue one\" | the blue logo |\r\n";
  fs.writeFileSync(path.join(d, "RULINGS.md"), oldRows);
  r = run(d, ["status"]);
  check("an old time form counts, the example does not", r.code === 0 && r.out.includes("RULINGS: 1,"));
  run(d, ["decide", "and red", "--reading", "red too"]);
  check("the old rows stay as they are", read(d, "RULINGS.md").includes("| Fri 9:05 AM | \"use the blue one\" | the blue logo |"));

  console.log("A broken head");
  d = desk();
  order(d, "good one");
  const broken = "---\nid: 0007\nstate: out\nno colon here\n---\ntext\n";
  fs.writeFileSync(path.join(d, "orders", "0007-broken.md"), broken);
  r = run(d, ["status"]);
  check("status says UNREADABLE and ends with 1", r.code === 1 && /UNREADABLE: orders\/0007-broken\.md/.test(r.out));
  r = run(d, ["out", "7"]);
  check("a broken order is left as it is", r.code === 1 && r.out.includes("UNREADABLE") && read(d, "orders/0007-broken.md") === broken);
  check("the good one still works", run(d, ["out", "1"]).code === 0);

  console.log("A folder that cannot be written");
  d = desk();
  fs.writeFileSync(path.join(d, "orders"), "a file where the folder should be");
  r = order(d, "nowhere");
  check("it says so and ends with 2", r.code === 2 && /COULD NOT|UNREADABLE/.test(r.out));
  check("a missing desk ends with 2", run(d, ["status", "--desk", path.join(d, "not there")]).code === 2);
  check("an empty folder is nothing there", run(desk(), ["status"]).out.includes("NOTHING THERE"));

  console.log("Done only with proof");
  d = desk();
  order(d, "a list");
  run(d, ["out", "1"]);
  r = run(d, ["looked", "1", "--proof", "opened list.md and counted 3 lines"]);
  check("not done while nothing is back", r.code === 1 && list(d, "done").length === 0);
  run(d, ["back", "1", "--answer-file", "-"], "I wrote list.md with three lines");
  for (const proof of ["", "ok", "I wrote list.md with three lines"]) run(d, ["looked", "1", "--proof", proof]);
  check("not done with no proof, a word, or the helper's own words", list(d, "done").length === 0);
  run(d, ["looked", "1", "--proof", "opened list.md and counted 3 lines"]);
  const done = list(d, "done")[0] ? read(d, "done/" + list(d, "done")[0]) : "";
  check("done with what was looked at", done.includes("state: done") && done.includes("proof: opened list.md and counted 3 lines"));
  check("pressed twice, nothing changes", run(d, ["looked", "1", "--proof", "opened list.md and counted 3 lines"]).out.includes("Nothing changed"));
  const log = read(d, "state/LOG.md").split("\n").filter(Boolean).map((l) => l.split(" | ")[1]);
  check("each step has one line in the log", log.join() === "order,out,back,done");

  console.log("The handover, and two sessions");
  d = desk();
  order(d, "open job");
  r = run(d, ["card", "--text-file", "-"], card);
  check("the card names the open order", r.code === 0 && read(d, "handover/0001-handover.md").includes("- 0001 waiting: open job"));
  run(d, ["card", "--text-file", "-"], card);
  check("pressed twice, one card", list(d, "handover").length === 1);
  check("not taken before it is read", run(d, ["card", "taken", "1"]).code === 1);
  r = run(d, ["sit"], "", "second00");
  check("a second session is noticed", r.out.includes("TWO SESSIONS") && run(d, ["status"]).out.includes("TWO SESSIONS"));
  check("a read back that forgets an order is refused", run(d, ["card", "read", "1", "--text-file", "-"], back("none"), "second00").code === 1);
  r = run(d, ["card", "read", "1", "--text-file", "-"], back("0001"), "second00");
  check("read back in the new session's words", r.code === 0 && read(d, "handover/0001-handover.md").includes("state: read"));
  check("the reader cannot mark its own card taken", run(d, ["card", "taken", "1"], "", "second00").code === 1);
  r = run(d, ["card", "taken", "1"]);
  check("the old session marks it taken", r.code === 0 && read(d, "handover/0001-handover.md").includes("state: taken"));
  r = run(d, ["out", "1"], "", "second00");
  check("after that the new session is alone", r.code === 0 && !r.out.includes("TWO SESSIONS"));

  console.log("Each refusal, with nothing changed");
  d = desk();
  // Every file of the desk but its own notes, to see that a refusal left them alone.
  const all = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => e.name === "state" ? [] :
    e.isDirectory() ? all(path.join(dir, e.name)) : [e.name + "\n" + fs.readFileSync(path.join(dir, e.name), "utf8")]).join("\n");
  const says = (what, args, pattern, input, who) => {
    const was = all(d), got = run(d, args, input, who);
    check(what, got.code === 1 && pattern.test(got.out) && all(d) === was);
  };
  const same = (what, args, input) => {
    const was = all(d), got = run(d, args, input);
    check(what, got.code === 0 && got.out.includes("Nothing changed") && all(d) === was);
  };
  order(d, "first");
  run(d, ["new", "order", "--title", "second", "--after", "1", "--text-file", "-"], "GOAL: second");
  const textArgs = ["--text-file", "-"];
  says("a word where a number belongs", ["out", "abc"], /Say the number/);
  says("a number nobody has", ["out", "9"], /There is no order/);
  says("an order without a title", ["new", "order", ...textArgs], /needs --title/, "GOAL");
  says("an order without a text", ["new", "order", "--title", "t"], /needs its text/);
  says("a manager nobody wrote down", ["new", "order", "--title", "t", "--for", "nobody", ...textArgs], /--for is/, "GOAL");
  says("a day that is no day", ["new", "order", "--title", "t", "--day", "Friday", ...textArgs], /--day is a day/, "GOAL");
  says("the same open title twice", ["new", "order", "--title", "first", ...textArgs], /this very title/, "GOAL");
  says("after an order nobody has", ["new", "order", "--title", "t", "--after", "77", ...textArgs], /There is no order/, "GOAL");
  says("new without order", ["new", "thing"], /Say: new order/);
  says("out before the one it comes after", ["out", "2"], /is not done/);
  says("back before it went out", ["back", "1", "--answer-file", "-"], /Only an order that is out/, "answer");
  says("stop without a why", ["stop", "1"], /Say why/);
  run(d, ["out", "1"]);
  same("out twice", ["out", "1"]);
  says("back with no answer", ["back", "1"], /Give the answer/);
  run(d, ["back", "1", "--answer-file", "-"], "the list is written");
  same("back twice with the same answer", ["back", "1", "--answer-file", "-"], "the list is written");
  says("out again after it came back", ["out", "1"], /Only a waiting order/);
  run(d, ["looked", "1", "--proof", "opened list.md and counted 3 lines"]);
  says("stop an order that is done", ["stop", "1", "--why", "no"], /stays as it is/);
  run(d, ["stop", "2", "--why", "not needed"]);
  same("stop twice", ["stop", "2", "--why", "not needed"]);
  fs.writeFileSync(path.join(d, "done", "0001-copy.md"), read(d, "done/0001-first.md"));
  says("two files with one number", ["looked", "1", "--proof", "opened list.md and counted 3 lines"], /two files/);
  says("words given twice", ["decide", "a", "--words-file", "-", "--reading", "r"], /Give the words once/, "b");
  says("a ruling without words", ["decide", "--reading", "r"], /word for word/);
  says("a ruling without our reading", ["decide", "a"], /Give our reading/);
  says("a time that is no time", ["decide", "a", "--reading", "r", "--at", "noon"], /--at is a time/);
  run(d, ["decide", "a", "--reading", "r", "--at", "2030-03-04 09:05"]);
  same("the same reading once more", ["decide", "--at", "2030-03-04 09:05", "--reading", "r"]);
  fs.writeFileSync(path.join(d, "RULINGS.md"), "my own notes, no table\n");
  says("a rulings file with no table is left alone", ["decide", "a", "--reading", "r"], /UNREADABLE: RULINGS\.md/);
  says("a log kind nobody knows", ["log", "dance", "-", "x"], /The kind is one of/);
  says("a log line with no words", ["log", "note"], /Say: log KIND/);
  says("a command nobody knows", ["dance"], /I do not know/);
  says("a flag with nothing after it", ["out", "1", "--desk"], /needs a value/);
  for (const [what, text, why] of [["no head", "hello\n", "no head"], ["a head that never closes", "---\nid: 0050\n", "never closed"],
    ["a line that is no name: value", "---\nid: 0050\nstate\n---\n", "is not name: value"],
    ["an id that is not the file's", "---\nid: 0002\nstate: out\n---\n", "not the number"], ["a state nobody knows", "---\nid: 0050\nstate: nearly\n---\n", "not one I know"]]) {
    fs.writeFileSync(path.join(d, "orders", "0050-x.md"), text);
    const got = run(d, ["status"]);
    check("status says UNREADABLE for " + what, got.code === 1 && got.out.includes("UNREADABLE: orders/0050-x.md") && got.out.includes(why));
  }
  fs.rmSync(path.join(d, "orders", "0050-x.md"));
  says("a card with a heading missing", ["card", ...textArgs], /needs the heading/, "## Now\nx\n");
  run(d, ["card", ...textArgs], card);
  says("a read back with a line missing", ["card", "read", "1", ...textArgs], /lines filled in/, "Next step: x\n", "second00");
  run(d, ["card", "read", "1", ...textArgs], back("nothing"), "second00");
  same("read back twice", ["card", "read", "1", ...textArgs], back("nothing"));
  order(d, "came in later");
  says("taken while the read back misses an order", ["card", "taken", "1"], /Not yet/);
  run(d, ["card", "--name", "newer", ...textArgs], card.replace("the flyer", "the sign"));
  says("reading an older card", ["card", "read", "1", ...textArgs], /is newer/, back("0004"), "second00");
  const last = list(d, "handover").length;
  run(d, ["card", "read", String(last), ...textArgs], back("0003"), "second00");
  run(d, ["card", "taken", String(last)]);
  same("taken twice", ["card", "taken", String(last)]);
  says("reading a card that was taken", ["card", "read", String(last), ...textArgs], /taken already/, back("0003 again"), "third000");
  d = desk();
  order(d, "waits for you");
  check("\"All well\" is not said while an order is open", !run(d, ["status"]).out.includes("All well"));
  d = desk();
  run(d, ["folders"]);
  fs.writeFileSync(path.join(d, "KEEP.md"), "x");
  run(d, ["decide", "go", "--reading", "go"]);
  r = run(d, ["status"]);
  check("a missing DECISIONS.md is named, and all is not well", r.out.includes("There is no DECISIONS.md.") && !r.out.includes("All well"));
  fs.writeFileSync(path.join(d, "DECISIONS.md"), "# Waiting for you\n");
  check("a desk with nothing open says all is well", run(d, ["status"]).out.includes("All well"));
  run(d, ["card", "--text-file", "-"], card, "");
  check("a card nobody read is not taken, even with nothing open", run(d, ["card", "taken", "1"], "", "").code === 1);
  check("without a session id no session is noted", !fs.existsSync(path.join(d, "state", "desk.json")) || !read(d, "state/desk.json").includes("\"\""));
  d = desk();
  order(d, "waits for you");
  check("without a session id it says it cannot tell", run(d, ["sit"], "", "").out.includes("cannot tell which session"));
  check("and a change still works", run(d, ["out", "1"], "", "").code === 0);
  fs.mkdirSync(path.join(d, "state", "desk.lock"));
  r = run(d, ["out", "1"]);
  check("a desk that stays busy says BUSY and ends with 2", r.code === 2 && r.out.includes("BUSY"));

  console.log("Nothing is passed over, and nothing unseen is \"well\"");
  d = desk();
  order(d, "one");
  says("words without their quotes are not cut to the first one", ["decide", "never", "send", "mail", "--reading", "r"], /pass over "send mail"/);
  says("a flag nobody knows", ["new", "order", "--title", "t", "--days", "2030-01-01", ...textArgs], /do not know --days/, "GOAL");
  says("a word after card", ["card", "tomorrow", ...textArgs], /pass over/, card);
  says("text before the first heading of a card", ["card", ...textArgs], /before the first heading/, "the bank said no\n" + card);
  says("a heading the card does not have", ["card", ...textArgs], /Watch out/, card + "## Watch out\nthe deposit is due\n");
  says("a heading twice", ["card", ...textArgs], /Now/, card + "## Now\nand this too\n");
  fs.writeFileSync(path.join(d, "state", "draft.txt"), "yes, the blue one");
  run(d, ["decide", "--words-file", "state/draft.txt", "--reading", "blue"]);
  check("the draft is gone once it is written down", !fs.existsSync(path.join(d, "state", "draft.txt")));
  fs.writeFileSync(path.join(d, "KEEP.md"), "x");
  fs.writeFileSync(path.join(d, "DECISIONS.md"), "# Waiting for you\n\n- Question: may I pay the 40 crowns?\n");
  r = run(d, ["status"]);
  check("a question with no heading is UNREADABLE", r.code === 1 && r.out.includes("UNREADABLE: DECISIONS.md"));
  check("a question with no heading never reads as nothing waits", r.out.includes("WAITING FOR YOU: not known"));
  fs.writeFileSync(path.join(d, "DECISIONS.md"), "# Waiting for you\n\n## The boat\n\n- Question: blue or red?\n- Question: and the mast?\n");
  r = run(d, ["status"]);
  check("a second question under one heading is named, and the first still shows", r.code === 1 && r.out.includes("UNREADABLE: DECISIONS.md") && r.out.includes("blue or red?"));
  fs.writeFileSync(path.join(d, "orders", "README.md"), "What this folder is for.\n");
  check("the README of a folder is not taken for an order", !run(d, ["status"]).out.includes("orders/README.md"));
  fs.writeFileSync(path.join(d, "DECISIONS.md"), "# Waiting for you\n");
  const table = read(d, "RULINGS.md");
  for (const [what, row] of [["a | in the words", "| 2030-03-04 09:05 | \"a | b\" | r |"], ["no last |", "| 2030-03-04 09:05 | \"a\" | r"], ["no first |", "2030-03-04 09:05 | \"a\" | r |"]]) {
    fs.writeFileSync(path.join(d, "RULINGS.md"), table.trimEnd() + "\n" + row + "\n");
    r = run(d, ["status"]);
    check("a ruling row with " + what + " is UNREADABLE", r.code === 1 && r.out.includes("UNREADABLE: RULINGS.md"));
  }
  fs.writeFileSync(path.join(d, "RULINGS.md"), table);
  fs.writeFileSync(path.join(d, "orders", "7-short.md"), "x");
  check("an order file without four digits is named", run(d, ["status"]).out.includes("UNREADABLE: orders/7-short.md"));
  fs.rmSync(path.join(d, "orders", "7-short.md"));
  const file = path.join(d, "orders", "0001-one.md");
  fs.writeFileSync(file, fs.readFileSync(file, "utf8").replace("state: waiting", "state: Out"));
  run(d, ["card", ...textArgs], card);
  check("the card names an order it cannot read", read(d, "handover/0001-handover.md").includes("0001 UNREADABLE"));
  says("a read back that leaves it out is refused", ["card", "read", "1", ...textArgs], /0001/, back("nothing"), "second00");
  for (const damaged of ["{\"sessions\":null}", "{half"]) {
    fs.writeFileSync(path.join(d, "state", "desk.json"), damaged);
    r = run(d, ["status"]);
    check("damaged session notes are UNREADABLE: " + damaged, r.code === 1 && r.out.includes("UNREADABLE: state/desk.json"));
    r = run(d, ["sit"]);
    check("and sit says so and goes on: " + damaged, r.code === 0 && r.out.includes("UNREADABLE: state/desk.json"));
  }
  d = desk();
  fs.mkdirSync(path.join(d, "archive"));
  fs.writeFileSync(path.join(d, "archive", "2030-03-LOG.md"), "old log");
  order(d, "after the log moved");
  check("a monthly log in archive/ is not an order number", list(d, "orders")[0].startsWith("0001-"));
  r = run(d, ["out", "1"]);
  check("the start text for a helper carries the full path", r.out.includes("Read " + path.join(fs.realpathSync(d), "orders") + path.sep + "0001-"));

  d = desk();
  const parts = ["Now", "Limits", "On hold and why", "Promised"];
  for (const empty of parts) for (const gap of ["", "\n"])
    says("an empty \"" + empty + "\" is refused" + (gap ? ", with a blank line" : ""), ["card", ...textArgs], new RegExp("needs the heading \"## " + empty + "\""),
      parts.map((p) => "## " + p + "\n" + (p === empty ? gap : "nothing\n")).join(""));
  says("words that are only spaces", ["decide", "--words-file", "-", "--reading", "r"], /word for word/, "   \n  ");
  run(d, ["card", ...textArgs], card);
  fs.writeFileSync(path.join(d, "handover", "0002-cut.md"), "---\nid: 0002\n");
  says("an older card while the newest cannot be read", ["card", "read", "1", ...textArgs], /UNREADABLE: handover/, back("nothing"), "second00");

  console.log("Help");
  r = run(d, ["--help"]);
  check("help is five lines", r.code === 0 && r.out.trim().split("\n").length === 5);

  fs.rmSync(root, { recursive: true, force: true });
  console.log(failed ? failed + " check(s) failed." : "All checks passed.");
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.log("  FAIL  the test itself stopped: " + e.message); process.exit(1); });
