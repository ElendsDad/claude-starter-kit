Built 2030-03-06T16:30:00+00:00 from managers/, orders/, done/, DECISIONS.md.

```mermaid
flowchart TD
  person["Person<br/>2 waiting in DECISIONS.md"]
  orch["Orchestrator<br/>5 open order(s)"]
  person --> orch
  role_0["Manager: delivery-manager<br/>market loading and van routes<br/>1 open"]
  orch --> role_0
  ord_1["0006 Map Saturday morning van route<br/>[waiting]"]
  role_0 --> ord_1
  role_2["Manager: display-manager<br/>window displays and shop signs<br/>1 open"]
  orch --> role_2
  ord_3["0003 Draft tulip window signs<br/>[out] [LATE]"]
  role_2 --> ord_3
  role_4["Manager: winter-wreaths [ended]<br/>winter wreath displays<br/>0 open"]
  orch --> role_4
  role_5["Helpers<br/>one-off orders<br/>2 open"]
  orch --> role_5
  ord_6["0007 Write Saturday bouquet care cards<br/>[waiting]"]
  role_5 --> ord_6
  ord_7["0004 Count wrapping paper and ribbon r...<br/>[back]"]
  role_5 --> ord_7
  role_8["Readers<br/>independent checks<br/>1 open"]
  orch --> role_8
  ord_9["0005 Check cold room morning checklist<br/>[out]"]
  role_8 --> ord_9
```
