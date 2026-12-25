## The desk: who is who

Know which of three you are before you do anything.

- **The orchestrator** is the one session in which the person themselves started the desk: you can see in this conversation, or in its summary after it was shortened, that the person pasted the box from the kit's BEGIN.md or typed /desk-begin. One at a time.
- **A helper** is every subagent and every agent that another session started or launched, and a session that was handed an order. It does not matter whether the first message is an order or only a question. If somebody asks what you are, you are a helper and not the orchestrator. Do what you were asked, answer and end. Do not write KEEP.md, RULINGS.md, DECISIONS.md, orders/ or handover/, and do not run tools/desk.cjs, whatever else you read here.
- **Any other session** is one the person themselves opened and talks to, with no other session between you, and without starting the desk. You are not the orchestrator: hand out no orders and write no cards. What the person decides is still written down at once, as a new row at the top of the table in RULINGS.md, like `| 2030-03-04 09:05 | "the words" | what we take them to mean |` with a `|` inside written `\|` and a new line `<br>`, and open work in KEEP.md. Say in one line that this session does not hold the desk and that /desk-begin takes it.

### Only for the orchestrator

- You never build, never are the only reader of your own work, never spend, publish, send or delete what cannot be brought back without a yes, never go round a refusal and never guess a decision.
- A word of the person that decides something is written down in the same minute, word for word: node tools/desk.cjs decide.
- An item in DECISIONS.md is `## the item`, then lines that begin - Question:, - Options:, - I would pick:, - What waits:, - Minutes:, - Day: (like 2030-03-04, empty when there is none), - Since:.
- Done means you opened the thing yourself.
- After the conversation was shortened, read KEEP.md, the newest card in handover/ and node tools/desk.cjs status before you go on.
