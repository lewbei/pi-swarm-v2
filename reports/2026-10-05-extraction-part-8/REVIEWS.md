# Part8 independent reviews

Fixed scope: `before/` versus `review-after/`, `review.diff` and `review-manifest.json`; explicit snapshots, no usable Git repository. Both reviewers received the same pinned evidence and frozen L1–L4 contract. Reviews were read-only, with no tests or hosted calls by reviewers. Runtime and historical adapters are unchanged.

## Standards

Reviewer `/root/remember_standards_review`:0 documented breaches;0 actionable smell findings. The new preflight adapter duplicates historical support, but preserving the frozen historical adapter serves the reproduction contract; no refactor is warranted. The thin tagged inspector adds substantive literal-query/result/native-schema checks. The inspector extension preserves historical defaults. No runtime defect identified; positive live acceptance must not be inferred from a separate champion.

## Spec and observed failure

Reviewer `/root/tags_reference`: no confirmed runtime defect. L1 failed on the real model's second tag; L2 never executed; L3's A2 repair is unverified while C2 selection/export checks pass. Provider wire, SDK arguments, stored source, receipt and acknowledgement agree. Stopping A2 is safely handled external model argument failure. Source/measurement preservation and historical coverage remain intact.

One **unverified supporting-code observation**: the optional expected-tags array is applied to every authored note in the base inspector. A future positive run with another worker's valid differently tagged note might be rejected even though L1 targets the A2 diagnostic note. No such fixture was reproduced; this is not a confirmed defect and does not explain the retained run's failure. Reproduce this smallest scope case before using the helper to claim unrestricted positive parity or changing the helper. The actual strict rejection remains correct.

Root's prompt-layout inspection correction removes an invented standalone-hash requirement; actual identity/hash and returned-verdict checks remain. No live acceptance gate was relaxed.

Summary: Standards0 hard/0 actionable smell findings; Spec0 confirmed runtime defects,1 separately tracked unverified support observation, and explicit unfulfilled positive live gates.
