# Snapshot identities

`before/` and baseline.json preserve existing source before Part9 additions. `review-after/` with readiness-manifest.json preserves initial readiness (4-test source). `after/` with final-manifest.json and final.diff is the canonical final review snapshot (13-test source and both ordinary adapters). Each snapshot is bound to its own manifest; readiness and final intentionally differ. Existing runtime/base/historical hashes remain unchanged.
