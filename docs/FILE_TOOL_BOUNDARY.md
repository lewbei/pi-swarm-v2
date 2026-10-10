# Pi Swarm file-tool boundary

Planner and worker sessions replace the Pi SDK's built-in file-tool definitions
with checked definitions of the same names. The planner receives `read`,
`grep`, `find`, and `ls` rooted at its baseline workspace. It has no write or
edit tool. Each worker receives `read`, `write`, and `edit` rooted at its own
revision workspace. Read-only input directories can be added explicitly to a
session; the current planner and worker calls pass none because task and plan
context is supplied in the prompt.

The boundary rejects `..` traversal, tilde expansion, paths outside the
assigned workspace or explicitly allowed read-only inputs, and paths whose
resolved symlink target escapes those roots. Reads may use an explicitly
allowed read-only input; writes and edits may use only the worker workspace.
New-file writes validate the nearest existing parent before creating
directories. The tools also reject common credential paths and hide `.git`,
`.pi`, `.codex`, and other protected directories from listing and search. The
trusted checker directory is outside the assigned workspace and is not granted
as a read-only input. Worker memory tools remain separate, branch-scoped SDK
custom tools.

`grep` and `find` use a bounded in-process walk rather than the SDK's default
external `rg`/`fd` processes. The walk skips symlinks and protected names and
uses common nested `.gitignore` patterns. The matcher covers common wildcards
and basic negation; it does not implement every Git ignore edge case.

Search work is capped at 5 seconds, 5,000 directory entries, 1,024 files, 2 MiB
per file, 16 MiB of file data, 1,000 matches or results, and 200,000 output
bytes. Exceeding a traversal, time, file, byte, pattern, or regex-worker safety
budget raises an explicit error and returns no partial search result. If grep
reaches its output-formatting cap, it reports `details.outputLimitReached` with
the bounded text. Patterns are limited to 1,024 characters, context to 100
lines, and each regular-expression match runs in a worker with a 1-second
timeout. Cancellation is checked during traversal, reads, matching, and output
formatting. Literal grep escapes regular-expression metacharacters, including
`*`.

This is application-level file containment, not an OS sandbox. File operations
recheck and canonicalize paths, but Node's path-based filesystem calls can
still race a concurrent rename or symlink change between validation and use.
The runtime process also retains the filesystem permissions of its OS user, so
other code running in that process could bypass these tool wrappers. Stronger
isolation requires OS-enforced permissions or a separate restricted process;
this change does not add either.

The focused test invokes the installed Pi SDK tool definitions directly and
checks registration, allowed reads/writes, traversal, external paths, symlink
escapes, protected paths, explicit read-only inputs (including a symlink alias
that remains read-only), and rejection of verifier file tools. It does not
create a model session prompt or contact a provider. Run it with the installed
SDK entry supplied explicitly:

```sh
PI_SWARM_REAL_SDK_MODULE=/path/to/@earendil-works/pi-coding-agent/dist/index.js \
  node --test tests/file-tool-boundary.test.mjs
```
