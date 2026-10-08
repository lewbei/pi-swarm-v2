# Worse-arm oracle correction

The pre-implementation CONTRACT.md and original failing green-cases.tap remain unchanged. The frozen worse-case hand oracle mistakenly credited the candidate's first success at n5 as an equation frontier endpoint. The agreed five budgets are12/9/6/3/0 for shared B12. Their completed rows are `(8,1,5),(8,1,5),(6,1,3),(0,0,0),(0,0,0)`; n5 is an intermediate prefix, not one of those endpoints.

Independent read-only agent review derived H1/2, P7/20 and V93/200=.465 for lambda1/10. The incumbent remains H2/3, P3/20, V391/600. The original329/600 assumed an unsampled endpoint and is invalidated. The runtime arithmetic is unchanged; only the incorrect test expectation is corrected. The candidate remains worse and its expected RETAINED decision is unchanged. No acceptance behavior or test strength was relaxed.

Affected plan: P3 worse-case scalar oracle only. Retain five separately reset whole-batch replay endpoints. Diagnose further failures before modifying runtime. The initial suite has9/10 passing tests; its one failure is this mistaken oracle, rather than unsafe adoption. UNKNOWN was separately reproduced and fixed.
