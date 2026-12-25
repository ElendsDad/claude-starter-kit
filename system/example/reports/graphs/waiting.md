Built 2030-03-06T16:30:00+00:00 from DECISIONS.md, orders/, done/.

```mermaid
flowchart LR
  wait_person["For the person &#40;DECISIONS.md&#41;<br/>2 item(s)"]
  w_0["Window sign wording for the Paper Tul...<br/>since 2030-03-05, due 2030-03-06, 2m"]
  w_0 --> wait_person
  w_1["Saturday market stall hours<br/>since 2030-03-06, due 2030-03-07, 3m"]
  w_1 --> wait_person
  wait_helper["For a helper or manager<br/>2 item(s)"]
  w_2["0003 Draft tulip window signs<br/>display-manager &#91;out&#93; [LATE]"]
  w_2 --> wait_helper
  w_3["0007 Write Saturday bouquet care cards<br/>helper &#91;waiting&#93;"]
  w_3 --> wait_helper
  wait_reader["For a reader<br/>1 item(s)"]
  w_4["0005 Check cold room morning checklist<br/>reader &#91;out&#93;"]
  w_4 --> wait_reader
  wait_order["For another order<br/>1 item(s)"]
  w_5["0006 Map Saturday morning van route<br/>waits on 0003, 0004"]
  w_5 --> wait_order
  wait_orchestrator["Back for orchestrator to look<br/>1 item(s)"]
  w_6["0004 Count wrapping paper and ribbo...<br/>helper &#91;back&#93;"]
  w_6 --> wait_orchestrator
```
