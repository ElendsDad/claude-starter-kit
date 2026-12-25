# Look at the thing, not the report

## The rule
"Done" means somebody looked at the file, the page or the rows. A command that ended without an error is not proof. A check that never failed is not proof either, and "none found" means nothing until the search found something you planted.

"Switched on" means the first real case was seen, not that the switch is set. Say which exact version was tested.

A command you hand to the person is tried first against a stand-in, with faults planted: something moved in between, no network, pressed twice, the wrong hour. It says what it will do, checks before it acts, can run twice, and ends with one clear line.

## Why
A copy with the right name was once older than what went out. A made-up example: a shop's nightly backup ran green for weeks and wrote an empty file every night.

## How to do it
```text
Open the result and say what you saw.
Plant a known fault, see the check fail, take the fault out.
Count what was searched. Empty and failed must not look alike.
Name the version you tested.
```
