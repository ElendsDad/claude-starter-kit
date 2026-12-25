Built 2030-03-06T16:30:00+00:00 from orders/, done/, RULINGS.md, rulings/.

```mermaid
flowchart LR
  subgraph job_0 ["0007 Write Saturday bouquet care cards"]
    j0_s0["word [ok]<br/>2030-03-04 09:05: &quot;list the spring st..."]
    j0_s1["order [ok]<br/>2030-03-06T11:30:00+00:00 for helper"]
    j0_s0 --> j0_s1
    j0_s2["out [open]<br/>not yet out"]
    j0_s1 -.-> j0_s2
    j0_s3["back [open]<br/>not yet back"]
    j0_s2 -.-> j0_s3
    j0_s4["looked [open]<br/>not yet looked"]
    j0_s3 -.-> j0_s4
    j0_s5["done [open]<br/>open &#40;waiting&#41;"]
    j0_s4 -.-> j0_s5
  end
  subgraph job_1 ["0006 Map Saturday morning van route"]
    j1_s0["word [ok]<br/>2030-03-04 09:05: &quot;list the spring st..."]
    j1_s1["order [ok]<br/>2030-03-06T10:00:00+00:00 for deliver..."]
    j1_s0 --> j1_s1
    j1_s2["out [open]<br/>not yet out"]
    j1_s1 -.-> j1_s2
    j1_s3["back [open]<br/>not yet back"]
    j1_s2 -.-> j1_s3
    j1_s4["looked [open]<br/>not yet looked"]
    j1_s3 -.-> j1_s4
    j1_s5["done [open]<br/>open &#40;waiting&#41;"]
    j1_s4 -.-> j1_s5
  end
  subgraph job_2 ["0005 Check cold room morning checklist"]
    j2_s0["word [ok]<br/>2030-03-04 09:05: &quot;list the spring st..."]
    j2_s1["order [ok]<br/>2030-03-05T15:00:00+00:00 for reader"]
    j2_s0 --> j2_s1
    j2_s2["out [ok]<br/>2030-03-06T09:00:00+00:00"]
    j2_s1 --> j2_s2
    j2_s3["back [open]<br/>not yet back"]
    j2_s2 -.-> j2_s3
    j2_s4["looked [open]<br/>not yet looked"]
    j2_s3 -.-> j2_s4
    j2_s5["done [open]<br/>open &#40;out&#41;"]
    j2_s4 -.-> j2_s5
  end
  subgraph job_3 ["0004 Count wrapping paper and ribbon rolls"]
    j3_s0["word [ok]<br/>2030-03-04 09:05: &quot;list the spring st..."]
    j3_s1["order [ok]<br/>2030-03-05T09:00:00+00:00 for helper"]
    j3_s0 --> j3_s1
    j3_s2["out [ok]<br/>2030-03-05T09:10:00+00:00"]
    j3_s1 --> j3_s2
    j3_s3["back [ok]<br/>2030-03-06T08:40:00+00:00"]
    j3_s2 --> j3_s3
    j3_s4["looked [open]<br/>not yet looked"]
    j3_s3 -.-> j3_s4
    j3_s5["done [open]<br/>open &#40;back&#41;"]
    j3_s4 -.-> j3_s5
  end
  subgraph job_4 ["0003 Draft tulip window signs"]
    j4_s0["word [ok]<br/>2030-03-05 14:20: &quot;keep yellow &#124; whit..."]
    j4_s1["order [ok]<br/>2030-03-04T11:00:00+00:00 for display..."]
    j4_s0 --> j4_s1
    j4_s2["out [ok]<br/>2030-03-04T11:15:00+00:00"]
    j4_s1 --> j4_s2
    j4_s3["back [open]<br/>not yet back"]
    j4_s2 -.-> j4_s3
    j4_s4["looked [open]<br/>not yet looked"]
    j4_s3 -.-> j4_s4
    j4_s5["done [open]<br/>open &#40;out&#41;"]
    j4_s4 -.-> j4_s5
  end
  subgraph job_5 ["0001 List spring stems with three day shelf life"]
    j5_s0["word [ok]<br/>2030-03-04 09:05: &quot;list the spring st..."]
    j5_s1["order [ok]<br/>2030-03-04T09:10:00+00:00 for helper"]
    j5_s0 --> j5_s1
    j5_s2["out [ok]<br/>2030-03-04T09:15:00+00:00"]
    j5_s1 --> j5_s2
    j5_s3["back [ok]<br/>2030-03-04T10:05:00+00:00"]
    j5_s2 --> j5_s3
    j5_s4["looked [ok]<br/>2030-03-04T10:20:00+00:00"]
    j5_s3 --> j5_s4
    j5_s5["done [ok]<br/>opened reports/stem-shelf-life.md and..."]
    j5_s4 --> j5_s5
  end
  subgraph job_6 ["0002 Print winter wreath poster"]
    j6_s0["word [ok]<br/>2030-03-04 09:05b: &quot;drop the winter w..."]
    j6_s1["order [ok]<br/>2030-03-04T08:30:00+00:00 for display..."]
    j6_s0 --> j6_s1
    j6_s2["out [ok]<br/>2030-03-04T08:45:00+00:00"]
    j6_s1 --> j6_s2
    j6_s3["back [stopped]<br/>not yet back"]
    j6_s2 --> j6_s3
    j6_s4["looked [ok]<br/>2030-03-04T09:12:00+00:00"]
    j6_s3 --> j6_s4
    j6_s5["done [stopped]<br/>stopped"]
    j6_s4 --> j6_s5
  end
```
