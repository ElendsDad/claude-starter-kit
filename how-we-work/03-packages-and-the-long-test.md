# Packages, and the long test

## The rule
Small finished changes travel together as one package: one closing hour, one test run, one reader. What comes late goes into the next one. Risky changes travel alone.

When the full test takes long, it is your clock. Run the new and changed tests first, on your own computer. Cut the long run into parts that run side by side. Push nothing while it runs, because each push begins it again.

## Why
With a test run of two hours, every small fault costs two hours. We learned this late.

## How to do it
```text
Collect small finished changes into one package with a closing hour.
What is late waits for the next one.
Run the new and changed tests here before the long run.
While the long run runs, push nothing.
A change to sign-in, money, personal data or safety goes alone.
```

The list for a package is [PACKAGE.md](../templates/PACKAGE.md). Who reads it: [a reader, by risk](04-a-reader-by-risk.md).
