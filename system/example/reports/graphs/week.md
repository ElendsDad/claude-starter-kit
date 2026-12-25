Built 2030-03-06T16:30:00+00:00 from orders/, done/.

```mermaid
flowchart TD
  hdr["Week 2030-03-04 to 2030-03-10<br/>Reference day: 2030-03-06 (option --now)"]
  subgraph day_0 ["Mon 2030-03-04"]
    wo_0["[DONE] 0001 List spring stems with thr...<br/>pkg: spring-window"]
  end
  subgraph day_1 ["Tue 2030-03-05"]
    wo_1["[LATE] 0003 Draft tulip window signs<br/>pkg: spring-window"]
    wo_2["[STOPPED] 0002 Print winter wreath poster<br/>pkg: spring-window"]
  end
  subgraph day_2 ["Wed 2030-03-06 &#40;today&#41;"]
    wo_3["[DUE] 0004 Count wrapping paper and r...<br/>pkg: spring-window"]
  end
  subgraph day_3 ["Thu 2030-03-07"]
    wo_4["[DUE] 0005 Check cold room morning ch...<br/>pkg: cold-room"]
  end
  subgraph day_4 ["Fri 2030-03-08"]
    wo_5["[DUE] 0006 Map Saturday morning van r...<br/>pkg: weekend-market"]
  end
  subgraph day_5 ["Sat 2030-03-09"]
    wo_6["[DUE] 0007 Write Saturday bouquet car...<br/>pkg: weekend-market"]
  end
  subgraph day_6 ["Sun 2030-03-10"]
    dempty_7["No orders due"]
  end
```
