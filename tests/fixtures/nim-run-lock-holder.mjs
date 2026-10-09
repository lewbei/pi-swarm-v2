import { acquireNimRunLock } from "../../nim-http-limiter.mjs";

const lockPath = process.argv[2];
if (!lockPath) throw new Error("Expected a top-level run lock path");

await acquireNimRunLock({ lockPath, runId: "offline-crash-owner" });
process.stdout.write("LOCKED\n");
setInterval(() => {}, 60_000);
