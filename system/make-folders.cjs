#!/usr/bin/env node
"use strict";

// Lays out the twelve desk folders from FORMS.md with short READMEs,
// plus empty memory/INDEX.md and state/LOG.md. Never overwrites existing files.

const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const FOLDERS = [
  "orders",
  "done",
  "letters",
  "rulings",
  "waiting-for-you",
  "memory",
  "state",
  "handover",
  "managers",
  "reports",
  "tools",
  "archive",
];

const EXTRA_FILES = [
  { dir: "memory", file: "INDEX.md", content: "" },
  { dir: "state", file: "LOG.md", content: "" },
];

const ROOT_FILES = ["KEEP.md", "RULINGS.md", "DECISIONS.md"];

const READMES = {
  orders: [
    "# orders",
    "",
    "What goes in: one file for each order that is waiting, out or back.",
    "Who writes: `desk order` and `desk collect`.",
    "When it leaves: moves to `done/` after somebody looked at the answer.",
    "Form: `0007-short-name.md`, as set out in `FORMS.md`.",
    "",
  ].join("\n"),
  done: [
    "# done",
    "",
    "What goes in: orders that were looked at or stopped, with the answer inside.",
    "Who writes: `desk collect`.",
    "When it leaves: moves to `archive/` after some months.",
    "Form: `0007-short-name.md`, as set out in `FORMS.md`.",
    "",
  ].join("\n"),
  letters: [
    "# letters",
    "",
    "What goes in: numbered notes passed between sessions.",
    "Who writes: any session.",
    "When it leaves: moves to `archive/` when read and answered.",
    "Form: `0003-from-to-short-name.md`, as set out in `FORMS.md`.",
    "",
  ].join("\n"),
  rulings: [
    "# rulings",
    "",
    "What goes in: older rulings, one file for each month, word for word.",
    "Who writes: the orchestrator.",
    "When it leaves: never.",
    "Form: monthly copies of rows moved out of `RULINGS.md`.",
    "",
  ].join("\n"),
  "waiting-for-you": [
    "# waiting-for-you",
    "",
    "What goes in: only the papers that belong to an open item in `DECISIONS.md`.",
    "Who writes: the orchestrator.",
    "When it leaves: leaves with the item when you answer.",
    "Keep this folder tidy so nothing sits here after a decision is made.",
    "",
  ].join("\n"),
  memory: [
    "# memory",
    "",
    "What goes in: `INDEX.md` and one file for each lasting fact.",
    "Who writes: the orchestrator.",
    "When it leaves: removed or moved to `archive/` when it is no longer true.",
    "Form: one line per fact in `INDEX.md`, with a headed file beside it.",
    "",
  ].join("\n"),
  state: [
    "# state",
    "",
    "What goes in: `LOG.md`, `context.jsonl`, `gate.json`, `watch.json` and program state files.",
    "Who writes: the programs.",
    "When it leaves: `LOG.md` moves to `archive/` each month; state files are updated in place.",
    "The head of each record file is the truth; `LOG.md` is history only.",
    "",
  ].join("\n"),
  handover: [
    "# handover",
    "",
    "What goes in: numbered handover cards for the next session.",
    "Who writes: `desk handover`, and the new session fills `## Read back`.",
    "When it leaves: never.",
    "Form: `0002-short-name.md`, as set out in `FORMS.md`.",
    "",
  ].join("\n"),
  managers: [
    "# managers",
    "",
    "What goes in: one file for each lasting helper, with its field and limits.",
    "Who writes: the orchestrator.",
    "When it leaves: moves to `archive/` when the manager ends.",
    "Form: `name.md`, as set out in `FORMS.md`.",
    "",
  ].join("\n"),
  reports: [
    "# reports",
    "",
    "What goes in: findings from helpers, `reports/graphs/` and `reports/board.html`.",
    "Who writes: helpers and programs.",
    "When it leaves: removed or moved to `archive/` when nobody needs it.",
    "Do not commit this folder in a public project.",
    "",
  ].join("\n"),
  tools: [
    "# tools",
    "",
    "What goes in: local programs and `TOOLS.md`, their list.",
    "Who writes: whoever saves a script for the desk.",
    "When it leaves: removed or moved to `archive/` when nobody runs it.",
    "Keep scripts small enough to read before running them.",
    "",
  ].join("\n"),
  archive: [
    "# archive",
    "",
    "What goes in: cut or closed files from the rest of the desk, word for word.",
    "Who writes: everybody.",
    "When it leaves: never.",
    "Keep file names intact so old order and letter numbers are never reused.",
    "",
  ].join("\n"),
};

function printHelp() {
  process.stdout.write(
    [
      "make-folders.cjs creates the twelve desk folders, their READMEs, memory/INDEX.md and state/LOG.md.",
      "Usage: node make-folders.cjs [--desk FOLDER] [--dry-run] [--help]",
      "It never overwrites an existing file, never deletes anything, and never touches paths outside the desk.",
      "It never creates KEEP.md, RULINGS.md or DECISIONS.md, and reports if any of those are missing.",
      "Exits 0 when all is well, 1 for bad options, and 2 when a path is unreadable, unwritable or unsafe.",
      "",
    ].join("\n")
  );
}

function parseArgs(argv) {
  const opts = { desk: process.cwd(), dryRun: false, help: false };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      opts.help = true;
    } else if (arg === "--dry-run") {
      opts.dryRun = true;
    } else if (arg === "--desk") {
      if (i + 1 >= argv.length) return { error: "missing folder after --desk" };
      opts.desk = path.resolve(argv[++i]);
    } else if (arg.startsWith("--desk=")) {
      const val = arg.slice("--desk=".length);
      if (!val) return { error: "missing folder after --desk=" };
      opts.desk = path.resolve(val);
    } else {
      return { error: "unknown option: " + arg };
    }
  }
  return opts;
}

function isInsideDesk(deskReal, candidateReal) {
  const rel = path.relative(deskReal, candidateReal);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function checkSymlinkInside(deskReal, targetPath, relLabel) {
  let targetRaw;
  try {
    targetRaw = fs.readlinkSync(targetPath);
  } catch (err) {
    return "could not read link " + relLabel + ": " + err.message;
  }
  const resolvedRaw = path.resolve(path.dirname(targetPath), targetRaw);
  if (!isInsideDesk(deskReal, resolvedRaw)) {
    return "link points outside the desk: " + relLabel;
  }
  try {
    const resolvedReal = fs.realpathSync(targetPath);
    if (!isInsideDesk(deskReal, resolvedReal)) {
      return "link points outside the desk: " + relLabel;
    }
  } catch (err) {
    return "broken or unreadable link: " + relLabel;
  }
  return null;
}

function checkWritableDir(dirPath, label) {
  try {
    fs.accessSync(dirPath, fs.constants.R_OK | fs.constants.W_OK);
  } catch (err) {
    return "folder cannot be written: " + label;
  }
  if (process.platform !== "win32") {
    try {
      const st = fs.statSync(dirPath);
      if ((st.mode & 0o222) === 0) {
        return "folder cannot be written: " + label;
      }
    } catch (err) {
      return "folder cannot be read: " + label;
    }
  }
  return null;
}

function writeNewFileAtomic(destPath, content) {
  const dir = path.dirname(destPath);
  const base = path.basename(destPath);
  const token = crypto.randomBytes(6).toString("hex");
  const tmpPath = path.join(dir, "." + base + ".tmp." + process.pid + "." + token);
  fs.writeFileSync(tmpPath, content, { encoding: "utf8", flag: "wx" });
  try {
    try {
      fs.linkSync(tmpPath, destPath);
    } catch (err) {
      if (err && err.code === "EEXIST") {
        return false;
      }
      if (err && (err.code === "EPERM" || err.code === "ENOTSUP" || err.code === "EXDEV")) {
        fs.writeFileSync(destPath, content, { encoding: "utf8", flag: "wx" });
      } else {
        throw err;
      }
    }
  } finally {
    try {
      fs.unlinkSync(tmpPath);
    } catch (_err) {
      // ignore cleanup error if already removed
    }
  }
  return true;
}

function fail2(msg) {
  process.stderr.write("unreadable or unsafe: " + msg + "\n");
  process.exit(2);
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.error) {
    process.stderr.write("error: " + opts.error + "\n");
    process.exit(1);
  }
  if (opts.help) {
    printHelp();
    process.exit(0);
  }

  let deskStat;
  try {
    deskStat = fs.statSync(opts.desk);
  } catch (err) {
    fail2("desk folder cannot be read: " + err.message);
  }
  if (!deskStat.isDirectory()) {
    fail2("desk path is not a folder");
  }

  let deskReal;
  try {
    deskReal = fs.realpathSync(opts.desk);
  } catch (err) {
    fail2("desk folder cannot be resolved: " + err.message);
  }

  const deskWriteErr = checkWritableDir(deskReal, ".");
  if (deskWriteErr) fail2(deskWriteErr);

  const plannedDirs = [];
  const plannedFiles = [];

  for (const name of FOLDERS) {
    const dirPath = path.join(deskReal, name);
    let lst = null;
    try {
      lst = fs.lstatSync(dirPath);
    } catch (err) {
      if (err.code !== "ENOENT") fail2("cannot inspect " + name + ": " + err.message);
    }

    if (lst) {
      if (lst.isSymbolicLink()) {
        const linkErr = checkSymlinkInside(deskReal, dirPath, name);
        if (linkErr) fail2(linkErr);
        let st;
        try {
          st = fs.statSync(dirPath);
        } catch (err) {
          fail2("cannot inspect link target " + name + ": " + err.message);
        }
        if (!st.isDirectory()) fail2("file where a folder should be: " + name);
      } else if (!lst.isDirectory()) {
        fail2("file where a folder should be: " + name);
      }

      const writeErr = checkWritableDir(dirPath, name);
      if (writeErr) fail2(writeErr);
      plannedDirs.push({ name, dirPath, exists: true });
    } else {
      plannedDirs.push({ name, dirPath, exists: false });
    }

    const targets = [{ rel: name + "/README.md", filePath: path.join(dirPath, "README.md"), content: READMES[name] }];
    for (const extra of EXTRA_FILES) {
      if (extra.dir === name) {
        targets.push({ rel: name + "/" + extra.file, filePath: path.join(dirPath, extra.file), content: extra.content });
      }
    }

    for (const item of targets) {
      if (!lst) {
        plannedFiles.push({ ...item, exists: false });
        continue;
      }
      let flst = null;
      try {
        flst = fs.lstatSync(item.filePath);
      } catch (err) {
        if (err.code !== "ENOENT") fail2("cannot inspect " + item.rel + ": " + err.message);
      }
      if (flst) {
        if (flst.isSymbolicLink()) {
          const linkErr = checkSymlinkInside(deskReal, item.filePath, item.rel);
          if (linkErr) fail2(linkErr);
          let fst;
          try {
            fst = fs.statSync(item.filePath);
          } catch (err) {
            fail2("cannot inspect link target " + item.rel + ": " + err.message);
          }
          if (fst.isDirectory()) fail2("folder where a file should be: " + item.rel);
        } else if (flst.isDirectory()) {
          fail2("folder where a file should be: " + item.rel);
        }
        plannedFiles.push({ ...item, exists: true });
      } else {
        plannedFiles.push({ ...item, exists: false });
      }
    }
  }

  let createdDirs = 0;
  let createdFiles = 0;
  let keptDirs = 0;
  let keptFiles = 0;

  for (const d of plannedDirs) {
    if (d.exists) {
      keptDirs++;
      process.stdout.write((opts.dryRun ? "would keep existing dir: " : "kept existing dir: ") + d.name + "/\n");
    } else {
      createdDirs++;
      if (opts.dryRun) {
        process.stdout.write("would create dir: " + d.name + "/\n");
      } else {
        try {
          fs.mkdirSync(d.dirPath);
        } catch (err) {
          fail2("could not create folder " + d.name + ": " + err.message);
        }
        process.stdout.write("created dir: " + d.name + "/\n");
      }
    }
  }

  for (const f of plannedFiles) {
    if (f.exists) {
      keptFiles++;
      process.stdout.write((opts.dryRun ? "would keep existing file: " : "kept existing file: ") + f.rel + "\n");
    } else {
      createdFiles++;
      if (opts.dryRun) {
        process.stdout.write("would create file: " + f.rel + "\n");
      } else {
        try {
          const wrote = writeNewFileAtomic(f.filePath, f.content);
          if (!wrote) {
            createdFiles--;
            keptFiles++;
            process.stdout.write("kept existing file: " + f.rel + "\n");
            continue;
          }
        } catch (err) {
          fail2("could not create file " + f.rel + ": " + err.message);
        }
        process.stdout.write("created file: " + f.rel + "\n");
      }
    }
  }

  const missingRoot = ROOT_FILES.filter((name) => {
    try {
      fs.lstatSync(path.join(deskReal, name));
      return false;
    } catch (_err) {
      return true;
    }
  });
  if (missingRoot.length > 0) {
    process.stdout.write(
      "note: missing " +
        missingRoot.join(", ") +
        " (not created here; START-HERE.md makes them from templates/).\n"
    );
  }

  if (opts.dryRun) {
    process.stdout.write(
      "dry run: would create " +
        createdDirs +
        " folder(s) and " +
        createdFiles +
        " file(s), keep " +
        keptDirs +
        " folder(s) and " +
        keptFiles +
        " file(s).\n"
    );
  } else if (createdDirs === 0 && createdFiles === 0) {
    process.stdout.write(
      "all well: nothing changed, all " +
        keptDirs +
        " folders and " +
        keptFiles +
        " files already exist.\n"
    );
  } else {
    process.stdout.write(
      "all well: created " +
        createdDirs +
        " folder(s) and " +
        createdFiles +
        " file(s), kept " +
        keptDirs +
        " folder(s) and " +
        keptFiles +
        " file(s).\n"
    );
  }
  process.exit(0);
}

main();
