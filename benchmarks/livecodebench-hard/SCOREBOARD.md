# Official LiveCodeBench v6 (Hard) Benchmark Scoreboard (`pi-swarm-v2`)

- **Updated At**: `2026-10-20T03:09:53.607Z`
- **Model**: `google/diffusiongemma-26b-a4b-it` (4 parallel shared-plan branches `A`–`D`)
- **Active Task**: `LCB_59`
- **Completed Tasks**: `79 / 80` (`76` worker-attempted, `3` pre-worker infra/interrupted)
- **Solved Tasks (`VERIFIED_CANDIDATE*`)**: `44 / 79` (`44 / 76` on worker-attempted tasks)
- **Trees Executed**: `150` (`9` multi-tree `T1 -> T2 / T3` rescues)
- **Verified Branch Executions (Terminal Tree)**: `105 / 306` (`105 / 564` across all trees)
- **Revision & Private Memory Recovery**: `82` solved on `R1`, `23 / 358` failed-`R1` branches recovered on `R2` via private episode memory (`8` tasks rescued solely by `R2`)
- **Memory Governance**: `105` branch memories promoted to `verifiedMemory`, `445` unverified branches blocked (`SKIPPED`), `906` cross-tree diagnostic entries
- **Total Official Test Cases Verified**: `1,792`
- **Total Runtime**: `86,586.7s`

| Task | Problem (`platform:id`) | Title | Cases (Pub + Priv) | Trees | Solved Branches | R1 / R2 Solved | Champion | Time (s) | Status |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: | :---: | :---: | :--- |
| `LCB/0` | `leetcode:3801` | count-beautiful-numbers | 2 + 40 (42) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1563.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/1` | `atcoder:abc397_d` | Cubes | 3 + 40 (43) | `T1->T3` | 0 / 2 | 0 R1 / 0 R2 | - | 731.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/2` | `atcoder:abc390_g` | Permutation Concatenation | 3 + 40 (43) | `T1->T2` | 0 / 4 | 0 R1 / 0 R2 | - | 812.8s | `FAILED` |
| `LCB/3` | `atcoder:abc400_e` | Ringo's Favorite Numbers 3 | 1 + 4 (5) | `T1` | 2 / 4 | 2 R1 / 0 R2 | D1 | 374.8s | `VERIFIED_CANDIDATE` |
| `LCB/4` | `leetcode:3739` | manhattan-distances-of-all-arrangements-of-pieces | 2 + 40 (42) | `T1` | 3 / 4 | 3 R1 / 0 R2 | B1 | 338.4s | `VERIFIED_CANDIDATE` |
| `LCB/5` | `leetcode:3783` | permutations-iv | 3 + 40 (43) | `T1->T2` | 3 / 4 | 2 R1 / 1 R2 | T2/C1 | 936.4s | `VERIFIED_CANDIDATE` |
| `LCB/6` | `atcoder:arc191_c` | A^n | 1 + 1 (2) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 973.8s | `NO_VERIFIED_CHAMPION` |
| `LCB/7` | `atcoder:arc192_e` | Snuke's Kyoto Trip | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1273.1s | `FAILED` |
| `LCB/8` | `atcoder:arc193_b` | Broken Wheel | 2 + 40 (42) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1999.1s | `NO_VERIFIED_CHAMPION` |
| `LCB/9` | `atcoder:arc194_b` | Minimum Cost Sort | 3 + 40 (43) | `T1` | 2 / 4 | 1 R1 / 1 R2 | B1 | 463.1s | `VERIFIED_CANDIDATE` |
| `LCB/10` | `leetcode:3777` | maximum-product-of-subsequences-with-an-alternating-sum-equal-to-k | 3 + 40 (43) | `T1->T2` | 0 / 4 | 0 R1 / 0 R2 | - | 697.2s | `FAILED` |
| `LCB/11` | `atcoder:abc396_g` | Flip Row or Col | 3 + 33 (36) | `T1` | 4 / 4 | 4 R1 / 0 R2 | A1 | 175.5s | `VERIFIED_CANDIDATE` |
| `LCB/12` | `atcoder:abc391_g` | Many LCS | 3 + 40 (43) | `T1` | 2 / 4 | 0 R1 / 2 R2 | D2 | 322s | `VERIFIED_CANDIDATE` |
| `LCB/13` | `atcoder:abc397_g` | Maximize Distance | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1724.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/14` | `atcoder:arc196_c` | Strongly Connected | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1389.3s | `NO_VERIFIED_CHAMPION` |
| `LCB/15` | `atcoder:arc194_d` | Reverse Brackets | 2 + 40 (42) | `T1->T3` | 3 / 4 | 2 R1 / 1 R2 | T3/A1 | 943.6s | `VERIFIED_CANDIDATE` |
| `LCB/16` | `atcoder:arc194_e` | Swap 0^X and 1^Y | 2 + 40 (42) | `T1` | 3 / 4 | 3 R1 / 0 R2 | D1 | 431s | `VERIFIED_CANDIDATE` |
| `LCB/17` | `atcoder:abc393_d` | Swap to Gather | 3 + 40 (43) | `T1` | 3 / 4 | 3 R1 / 0 R2 | C1 | 347.2s | `VERIFIED_CANDIDATE` |
| `LCB/18` | `atcoder:abc394_f` | Alkane | 3 + 40 (43) | `T1->T2` | 1 / 4 | 1 R1 / 0 R2 | T2/C1 | 1104.7s | `VERIFIED_CANDIDATE` |
| `LCB/19` | `leetcode:3770` | lexicographically-smallest-generated-string | 3 + 40 (43) | `T1` | 2 / 4 | 2 R1 / 0 R2 | C1 | 283.1s | `VERIFIED_CANDIDATE` |
| `LCB/20` | `leetcode:3765` | minimum-cost-to-divide-array-into-subarrays | 2 + 40 (42) | `T1` | 1 / 4 | 0 R1 / 1 R2 | C2 | 333.3s | `VERIFIED_CANDIDATE` |
| `LCB/21` | `atcoder:abc399_f` | Range Power Sum | 3 + 40 (43) | `T1` | 2 / 4 | 2 R1 / 0 R2 | tied | 1293.4s | `VERIFIED_CANDIDATES` |
| `LCB/22` | `atcoder:abc389_g` | Odd Even Graph | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2150.4s | `NO_VERIFIED_CHAMPION` |
| `LCB/23` | `atcoder:abc397_f` | Variety Split Hard | 2 + 40 (42) | `T1` | 1 / 4 | 0 R1 / 1 R2 | B2 | 840.2s | `VERIFIED_CANDIDATE` |
| `LCB/24` | `atcoder:abc398_f` | ABCBA | 3 + 40 (43) | `T1` | 4 / 4 | 4 R1 / 0 R2 | A1 | 127.9s | `VERIFIED_CANDIDATE` |
| `LCB/25` | `atcoder:abc388_f` | Dangerous Sugoroku | 3 + 40 (43) | `T1->T3` | 1 / 4 | 1 R1 / 0 R2 | T3/D1 | 1807.1s | `VERIFIED_CANDIDATE` |
| `LCB/26` | `atcoder:arc192_d` | Fraction Line | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2854.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/27` | `atcoder:arc192_b` | Fennec VS. Snuke 2 | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1703.1s | `NO_VERIFIED_CHAMPION` |
| `LCB/28` | `atcoder:abc388_e` | Simultaneous Kagamimochi | 3 + 40 (43) | `T1` | 4 / 4 | 4 R1 / 0 R2 | C1 | 149.4s | `VERIFIED_CANDIDATE` |
| `LCB/29` | `atcoder:arc190_a` | Inside or Outside | 4 + 40 (44) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2341.5s | `NO_VERIFIED_CHAMPION` |
| `LCB/30` | `atcoder:abc392_f` | Insert | 2 + 40 (42) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 884.4s | `NO_VERIFIED_CHAMPION` |
| `LCB/31` | `atcoder:arc196_b` | Torus Loop | 1 + 1 (2) | `T1->T3` | 1 / 4 | 1 R1 / 0 R2 | T3/A1 | 1771.1s | `VERIFIED_CANDIDATE` |
| `LCB/32` | `atcoder:abc393_e` | GCD of Subset | 3 + 40 (43) | `T1` | 4 / 4 | 4 R1 / 0 R2 | tied | 613.5s | `VERIFIED_CANDIDATES` |
| `LCB/33` | `atcoder:abc387_f` | Count Arrays | 3 + 40 (43) | `T1->T2` | 2 / 4 | 1 R1 / 1 R2 | T2/B2 | 945.7s | `VERIFIED_CANDIDATE` |
| `LCB/34` | `leetcode:3733` | length-of-longest-v-shaped-diagonal-segment | 4 + 40 (44) | `T1` | 1 / 4 | 0 R1 / 1 R2 | A2 | 543.2s | `VERIFIED_CANDIDATE` |
| `LCB/35` | `atcoder:abc394_g` | Dense Buildings | 1 + 40 (41) | `T1->T2` | 1 / 4 | 0 R1 / 1 R2 | T2/A2 | 972.2s | `VERIFIED_CANDIDATE` |
| `LCB/36` | `atcoder:arc193_a` | Complement Interval Graph | 2 + 40 (42) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1517.8s | `NO_VERIFIED_CHAMPION` |
| `LCB/37` | `atcoder:abc391_e` | Hierarchical Majority Vote | 2 + 40 (42) | `T1` | 4 / 4 | 4 R1 / 0 R2 | tied | 379.4s | `VERIFIED_CANDIDATES` |
| `LCB/38` | `atcoder:abc395_e` | Flip Edge | 4 + 40 (44) | `T1` | 3 / 4 | 3 R1 / 0 R2 | tied | 125.6s | `VERIFIED_CANDIDATES` |
| `LCB/39` | `atcoder:abc394_e` | Palindromic Shortest Path | 2 + 40 (42) | `T1` | 2 / 4 | 2 R1 / 0 R2 | A1 | 162.3s | `VERIFIED_CANDIDATE` |
| `LCB/40` | `leetcode:3701` | minimum-cost-good-caption | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2128.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/41` | `atcoder:abc399_e` | Replace | 4 + 40 (44) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 775.3s | `NO_VERIFIED_CHAMPION` |
| `LCB/42` | `atcoder:abc390_f` | Double Sum 3 | 3 + 40 (43) | `T1` | 4 / 4 | 3 R1 / 1 R2 | tied | 214.5s | `VERIFIED_CANDIDATES` |
| `LCB/43` | `atcoder:abc388_g` | Simultaneous Kagamimochi 2 | 2 + 40 (42) | `T1` | 1 / 4 | 1 R1 / 0 R2 | C1 | 351.8s | `VERIFIED_CANDIDATE` |
| `LCB/44` | `atcoder:abc398_d` | Bonfire | 3 + 40 (43) | `T1` | 4 / 4 | 4 R1 / 0 R2 | B1 | 148.9s | `VERIFIED_CANDIDATE` |
| `LCB/45` | `atcoder:abc389_e` | Square Price | 2 + 40 (42) | `T1` | 3 / 4 | 2 R1 / 1 R2 | B2 | 231.7s | `VERIFIED_CANDIDATE` |
| `LCB/46` | `atcoder:arc196_a` | Adjacent Delete | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1793s | `NO_VERIFIED_CHAMPION` |
| `LCB/47` | `atcoder:arc193_d` | Magnets | 1 + 1 (2) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1164s | `NO_VERIFIED_CHAMPION` |
| `LCB/48` | `atcoder:arc190_d` | Matrix Pow Sum | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2011.4s | `NO_VERIFIED_CHAMPION` |
| `LCB/49` | `atcoder:arc195_e` | Random Tree Distance | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1822.8s | `NO_VERIFIED_CHAMPION` |
| `LCB/50` | `atcoder:abc390_e` | Vitamin Balance | 2 + 40 (42) | `T1` | 1 / 4 | 0 R1 / 1 R2 | A2 | 739.7s | `VERIFIED_CANDIDATE` |
| `LCB/51` | `atcoder:arc195_c` | Hamiltonian Pieces | 1 + 4 (5) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2245.8s | `NO_VERIFIED_CHAMPION` |
| `LCB/52` | `atcoder:arc195_b` | Uniform Sum | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1860.4s | `NO_VERIFIED_CHAMPION` |
| `LCB/53` | `atcoder:abc398_g` | Not Only Tree Game | 3 + 40 (43) | `T1->T3` | 0 / 2 | 0 R1 / 0 R2 | - | 1371.2s | `NO_VERIFIED_CHAMPION` |
| `LCB/54` | `leetcode:3781` | maximize-the-distance-between-points-on-a-square | 3 + 40 (43) | `T1` | 1 / 4 | 1 R1 / 0 R2 | A1 | 384s | `VERIFIED_CANDIDATE` |
| `LCB/55` | `atcoder:abc389_f` | Rated Range | 3 + 40 (43) | `T1->T2` | 0 / 4 | 0 R1 / 0 R2 | - | 377.9s | `FAILED` |
| `LCB/56` | `atcoder:abc391_f` | K | 3 + 40 (43) | `T1` | 2 / 4 | 2 R1 / 0 R2 | tied | 750.1s | `VERIFIED_CANDIDATES` |
| `LCB/57` | `leetcode:3697` | minimum-increments-for-target-multiples-in-an-array | 3 + 40 (43) | `T1` | 1 / 4 | 0 R1 / 1 R2 | A2 | 1126.1s | `VERIFIED_CANDIDATE` |
| `LCB/58` | `leetcode:3696` | count-substrings-divisible-by-last-digit | 3 + 40 (43) | `T1` | 3 / 4 | 3 R1 / 0 R2 | tied | 1055.4s | `VERIFIED_CANDIDATES` |
| `LCB/60` | `atcoder:arc195_d` | Swap and Erase | 1 + 1 (2) | `T1` | 0 / 4 | 0 R1 / 0 R2 | - | 300.8s | `FAILED` |
| `LCB/61` | `atcoder:arc196_d` | Roadway | 2 + 40 (42) | `T1` | 0 / 4 | 0 R1 / 0 R2 | - | 600.6s | `FAILED` |
| `LCB/62` | `atcoder:abc395_f` | Smooth Occlusion | 4 + 40 (44) | `T1` | 2 / 4 | 1 R1 / 1 R2 | D1 | 617.6s | `VERIFIED_CANDIDATE` |
| `LCB/63` | `atcoder:abc397_e` | Path Decomposition of a Tree | 2 + 40 (42) | `T1->T2` | 1 / 2 | 1 R1 / 0 R2 | T2/B1 | 2775s | `VERIFIED_CANDIDATE` |
| `LCB/64` | `leetcode:3692` | shortest-matching-substring | 4 + 40 (44) | `T1->T2` | 4 / 4 | 0 R1 / 4 R2 | T2/tied | 1380.8s | `VERIFIED_CANDIDATES` |
| `LCB/65` | `leetcode:3762` | maximize-the-minimum-game-score | 2 + 40 (42) | `T1->T2` | 0 / 4 | 0 R1 / 0 R2 | - | 1907.4s | `NO_VERIFIED_CHAMPION` |
| `LCB/66` | `atcoder:arc191_d` | Moving Pieces on Graph | 3 + 40 (43) | `T1->T3` | 0 / 2 | 0 R1 / 0 R2 | - | 2129.3s | `NO_VERIFIED_CHAMPION` |
| `LCB/67` | `atcoder:abc400_g` | Patisserie ABC 3 | 2 + 4 (6) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1188.4s | `FAILED` |
| `LCB/68` | `atcoder:abc393_f` | Prefix LIS Query | 2 + 40 (42) | `T1` | 3 / 4 | 3 R1 / 0 R2 | tied | 268.3s | `VERIFIED_CANDIDATES` |
| `LCB/69` | `leetcode:3744` | minimum-operations-to-make-array-elements-zero | 2 + 40 (42) | `T1` | 4 / 4 | 4 R1 / 0 R2 | tied | 195.7s | `VERIFIED_CANDIDATES` |
| `LCB/70` | `leetcode:3687` | longest-special-path | 2 + 40 (42) | `T1` | 1 / 4 | 1 R1 / 0 R2 | C1 | 712.1s | `VERIFIED_CANDIDATE` |
| `LCB/71` | `atcoder:arc194_c` | Cost to Flip | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 1999.5s | `NO_VERIFIED_CHAMPION` |
| `LCB/72` | `leetcode:3725` | maximum-and-minimum-sums-of-at-most-size-k-subarrays | 2 + 40 (42) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 3035.3s | `NO_VERIFIED_CHAMPION` |
| `LCB/73` | `atcoder:abc392_g` | Fine Triplets | 3 + 40 (43) | `T1->T3` | 0 / 4 | 0 R1 / 0 R2 | - | 2794.3s | `NO_VERIFIED_CHAMPION` |
| `LCB/74` | `leetcode:3717` | minimum-operations-to-make-elements-within-k-subarrays-equal | 2 + 40 (42) | `T1` | 3 / 4 | 1 R1 / 2 R2 | D1 | 1067.2s | `VERIFIED_CANDIDATE` |
| `LCB/75` | `leetcode:3789` | maximize-subarrays-after-removing-one-conflicting-pair | 2 + 40 (42) | `T1` | 3 / 4 | 1 R1 / 2 R2 | tied | 981.4s | `VERIFIED_CANDIDATES` |
| `LCB/76` | `atcoder:abc396_e` | Min of Restricted Sum | 3 + 40 (43) | `T1` | 4 / 4 | 4 R1 / 0 R2 | tied | 295.6s | `VERIFIED_CANDIDATES` |
| `LCB/77` | `leetcode:3674` | count-non-decreasing-subarrays-after-k-operations | 2 + 40 (42) | `T1` | 0 / 4 | 0 R1 / 0 R2 | - | 6.7s | `FAILED` |
| `LCB/78` | `atcoder:abc396_f` | Rotated Inversions | 3 + 40 (43) | `T1` | 1 / 4 | 1 R1 / 0 R2 | B1 | 1768.9s | `VERIFIED_CANDIDATE` |
| `LCB/79` | `atcoder:arc190_c` | Basic Grid Problem with Updates | 2 + 40 (42) | `T1->T2` | 0 / 2 | 0 R1 / 0 R2 | - | 3610.2s | `INTERRUPTED` |
