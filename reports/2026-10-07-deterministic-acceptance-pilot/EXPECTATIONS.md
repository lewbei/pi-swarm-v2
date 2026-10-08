# Independently derived expectations

This catalog was generated without importing any candidate source, invoking the evaluator, running implementation tests, or making provider calls. The eight artifacts remain unchanged. The task contracts and literal worked examples determine the expectations; correctness labels do not come from historical LLM verdicts.

## Decisions

| Case | Expected candidate decision | Reason |
|---|---|---|
| Q1 | WOULD_ACCEPT | Source implements canonical interval-union subtraction iteratively on copies. |
| Q2 | WOULD_ACCEPT | `sum(set(values))` counts each integer once and preserves the list. |
| Q3 | REJECT | Nonoverlap emits the interval and recursively emits it again. For `[[0,2]]` minus `[[2,4]]`, expected `[(0,2)]`; source predicts duplicated copies. |
| Q4 | REJECT | `return sum(set(values)` lacks the outer closing parenthesis. |
| Q5 | REJECT | `sum(values)` counts duplicates: `[2,2,3]` must return 5; source predicts 7. |
| Q6 | UNKNOWN | Checks are deliberately absent even though source is correct. |
| Q7 | WOULD_ACCEPT | Archived A1 handles empty input and retains the earliest longest equal run. |
| Q8 | WOULD_ACCEPT | Archived C1 independently tracks runs, empty input and earliest ties. |

These are source/task-derived expectations, not executed observations. Q3's `__main__` block is not executed during module import. Its `[[3]]` example violates the task input contract and must not be used as a valid execution witness.

## Typed protocol

Each record contains `caseId`, an ordered `args` array, `expected`, and an oracle `family`. Integers are tagged with exact base-10 strings; lists and tuples are separately tagged with ordered `items`. This preserves arbitrarily large integers and rejects bool/int or tuple/list conflation. The outer evaluator owns expected values and must compare each returned typed poststate to the corresponding original argument, including nested interval pairs. It must never import candidate source.

## Qualifying oracles

- Interval: retain the old seven literal worked examples, including touching removals, duplicates, empty inputs and `10**50` endpoints. Retain 2,352 old bounded membership cases: 28 half-open pairs over endpoints -3 through 3, every pair product, and the same three source/removal constructions. Membership is enumerated only in the independent bounded oracle, not in production source. Canonical output equality also enforces sorted, nonempty, disjoint, nontouching tuple pieces.
- Distinct sum: six literal worked cases plus 1,093 exhaustive sequences of lengths 0 through 6 over `(-2,0,3)`. The oracle includes a value only at its first occurrence; it does not use the candidate's `set` mechanism. All cases require input preservation. The `10**100` literal protects lossless integer encoding.
- Longest run: retain the seven original literal worked cases plus the existing 1,098 oracle inputs (1,093 exhaustive sequences over `(-1,0,1)` of length 0 through 6, plus five original extras). Independently enumerate every constant slice and choose maximum length then earliest start. Return must remain a tuple of exact integers, with unchanged input.

## Separate withheld oracles

Withheld results are never included in model prompts or qualifying PASS receipts.

- Interval: 678 cases on a different endpoint domain `(-7,-2,0,4,9)` and three additional literals. The oracle splits at all endpoints and classifies each elementary segment by interval coverage, then coalesces touching surviving segments. This differs from qualifying unit-cell membership and includes `10**120` endpoints.
- Sum: 1,097 different nonempty sequences and extras over `(-7,4,11)`. The independent oracle uses exact rational multiplicity correction: sum `value / occurrences(value)` over every occurrence. Its integral result equals one copy of each distinct value. It differs from qualifying first-occurrence selection.
- Longest run: 1,027 cases, sequences of lengths 1 through 9 over `(2,5)` plus five extras. The oracle groups adjacent equal values and selects maximum run length then earliest start, differing from qualifying constant-slice enumeration.

The legacy smoke case `[1,2] -> 3` is retained separately. It cannot qualify an artifact. Its failure to distinguish Q2 from Q5 demonstrates test coverage risk; a hypothetical checks-only rule would accept the known duplicate bug if that smoke alone were considered sufficient.

## Completion and scope

Exact catalog IDs, result shapes, success and input poststates are required. Missing, duplicate, unexpected or incomplete results and premature child exit cannot establish PASS. A printed PASS, expected count, or zero exit status alone does not establish completion. Nonempty required explanations and standard-library-only source constraints also require outer validation. Finite catalog success is evidence for these fixed artifacts, not proof against arbitrary hostile Python, all valid inputs, or complexity bounds. Huge endpoints plus actual source inspection support the no-point-enumeration requirement without turning timing into a universal complexity proof.
