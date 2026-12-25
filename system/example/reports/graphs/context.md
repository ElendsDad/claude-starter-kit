Built 2030-03-06T16:30:00+00:00 from state/context.jsonl.

```mermaid
flowchart LR
  c_0["03-04 09:00 &#40;session-1&#41;<br/>conv 12%, 5h 8%, wk 4%"]
  c_1["03-04 12:00 &#40;session-1&#41;<br/>conv 38%, 5h 24%, wk 9%"]
  c_0 --> c_1
  c_2["03-04 17:30 &#40;session-1&#41;<br/>conv 67%, 5h 49%, wk 14%"]
  c_1 --> c_2
  c_3["03-05 09:00<br/>GAP: conv unknown (null)<br/>5h unknown, wk 18%"]
  c_2 -.-> c_3
  c_4["03-05 13:30 &#40;session-2&#41;<br/>conv 41%, 5h 29%, wk 22%"]
  c_3 -.-> c_4
  c_5["03-06 09:30 &#40;session-3&#41;<br/>conv 26%, 5h 19%, wk 27%"]
  c_4 --> c_5
  c_6["03-06 16:15 &#40;session-3&#41;<br/>conv 54%, 5h 36%, wk 31%"]
  c_5 --> c_6
```
