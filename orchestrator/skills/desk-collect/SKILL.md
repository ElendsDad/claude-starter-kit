---
name: desk-collect
description: Take in what a helper brought back. Use when a helper answers. Look at the thing itself, then take it or send a new order.
---

Only the orchestrator does this.

1. Keep the answer as it came: write it into `state/draft.txt` with your file tool, then run
   `node tools/desk.cjs back NUMBER --answer-file state/draft.txt`.

2. **Open the thing itself.** Read the file, view the page, count the rows, run the check. The
   helper's sentence that it works is not a look.
3. **Good:** `node tools/desk.cjs looked NUMBER --proof "what you opened and saw, in one line"`.
   Where a mistake would reach a customer, money, sign-in or somebody's data, give it to a fresh
   reader before you say done.
4. **Not good:** `node tools/desk.cjs stop NUMBER --why "what is wrong"`, then a new order (desk-order)
   that says what was wrong. Never wake the ended helper.
5. **No answer will come** (the helper or its session is gone): look at what it left, stop the
   order, and write a new one for the rest.
6. Update KEEP.md. A new question for the person goes into DECISIONS.md, as below. Then one screen:
   what was done, what waits, what is next. Leave `Day` empty when there is none.

```
## the item
- Question: 
- Options: 
- I would pick: 
- What waits: 
- Minutes: 
- Day: 2030-03-04
- Since: 2030-03-01
```
