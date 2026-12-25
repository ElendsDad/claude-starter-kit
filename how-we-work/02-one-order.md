# One order, one worker, one branch

## The rule
A worker gets one order, its own copy of the code and one branch, and then it ends. A branch is a separate line of changes in git. A stopped worker is not woken. A new one, under a new name, gets the rest.

The order stands alone, because asking back is costly. It says: decide inside the rules, or leave the step out and say so. Before writing it, look whether the thing is already built.

Before a push, post or message, check which account does it, because a tool uses whatever is signed in. Give the assistant its own account where you can, and check the name on the commit too.

## Why
A woken worker had lost who it was and which account it may write with. More than once, a thing we were about to order was already built.

## How to do it
```text
First look whether this is already built.
One goal, its own copy of the code, one branch. Then you end.
Decide inside these rules, or leave the step out and say so.
Before a push or a message, say which account you use.
If no account is named, stop. Do not use mine.
```

The order itself is [HELPER-ORDER.md](../templates/HELPER-ORDER.md).
