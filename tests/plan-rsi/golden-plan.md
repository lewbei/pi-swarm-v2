# Master Architecture Plan

## 1. System Objective & Data Flow

Design a fault-tolerant distributed key-value cache (< 5ms p99). Flow: Client -> `src/router.mjs` -> `src/lru-shard.mjs` -> StorageNode.

## 2. Shared Data Models & State Schema

- `CacheEntry = { entryId: string, key: string, value: Uint8Array, expiresAtMs: number, prev: string|null, next: string|null }`

- `ShardState = { shardId: string, capacity: number, reservedBytes: number, size: number, headKey: string|null, tailKey: string|null }`

## 3. File Structure & Exported Function Contracts

- `src/router.mjs`: HTTP routing & key validation — `routeRequest(req, res): Promise<{ status: number }>`, `validateCacheKey(key: string): { ok: boolean, code: string }`

- `src/lru-shard.mjs`: O(1) LRU shard — `getEntry(key: string, nowMs: number): CacheEntry|null`, `putEntry(key: string, val: Uint8Array, ttlMs: number): { evictedKey: string|null }`, `evictTail(): string|null`

- `tests/cache.test.mjs`: Eviction & TTL unit tests — `testCapacityEviction()`, `testTtlExpiry()`

## 4. Per-Function Internal Logic & Algorithms

- `getEntry`: Check map; if expired (`nowMs >= expiresAtMs`), unlink node and return `null`; else splice node to `headKey` in O(1).

- `putEntry`: Guard `validateCacheKey(key)`; if `size === capacity`, call `evictTail()`; insert at `headKey` preserving `size <= capacity`.

## 5. 5-Column Control-Flow State Dispatch Table

| State | Trigger / Guard | Action Fn | Next State | Fallback / Recovery |

|---|---|---|---|---|

| IDLE | `!validateCacheKey(key).ok` | `routeRequest(req, res)` | REJECTED_400 | Return `{ ok: false, code: 'INVALID_KEY' }` |

| LOOKUP | `nowMs < expiresAtMs` | `getEntry(key, nowMs)` | CACHE_HIT | Splice node to `headKey` |

| INSERT | `size === capacity` | `putEntry(key, val, ttlMs)` | STORED_MRU | Call `evictTail()` before insert |

## 6. Phased Build Criteria, Acceptance Test Matrix & Qualified Bounds

- Phase 1 (Foundation): Implement `src/lru-shard.mjs` O(1) doubly-linked list + Map (< 2ms local lookup, 256MB cap).

- Phase 2 (Routing): Implement `src/router.mjs` dispatch table and key guards.

- Phase 3 (Verification): Run `node --test tests/cache.test.mjs` covering capacity=1 eviction and TTL expiry edge cases.

| Test Case | Concrete Input | Expected Output | Bound |

|---|---|---|---|

| T1 Happy Path | `putEntry('k1', val, 5000)` then `getEntry('k1', 100)` | Returns `CacheEntry`, moves `'k1'` to `headKey` | < 1ms |

| T2 Invariant Cap | `capacity = 1`, insert `'k1'` then `'k2'` | `evictTail()` evicts `'k1'`, `size <= 1` holds | O(1) |

| T3 Boundary TTL | `nowMs === expiresAtMs` (`1000 === 1000`) | Unlinks expired node, returns `null` | < 1ms |

| T4 Invalid Key | `validateCacheKey('')` (empty string) | Rejects with `{ ok: false, code: 'INVALID_KEY' }` | < 1ms |

| T5 Duplicate Race | Two `putEntry('k1', ...)` updates | Overwrites in-place at `headKey`, `size` unchanged | O(1) |

| T6 Empty Evict | `evictTail()` on empty shard (`size === 0`) | Returns `null` without pointer error | O(1) |
