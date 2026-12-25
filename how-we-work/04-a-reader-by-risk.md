# A reader who did not build it, by risk

## The rule
The one who built a thing is the worst one to check it. How much checking depends on what can break.

An ordinary package is read once. What touches secrets, sign-in, money, personal data or somebody's safety gets its own reader, and there a second one.

A builder that works on another computer, in the cloud, brings its own fresh reader, for at most three rounds. Nothing private goes into an order for the cloud.

## Why
We no longer ask for two reviews on every change. The effort belongs where something can break.

## How to do it
```text
Give a reader the change and the order, not your reasons.
Say before the reading what may block. Everything else is a note for later.
A mend is a new change: read what it touched.
Ordinary changes: one reading for the whole package.
Secrets, sign-in, money, personal data, safety: a reader of its own, then a second.
At most three rounds before you hand it in.
```

The shape of the answer is [READER-ANSWER.md](../templates/READER-ANSWER.md).
