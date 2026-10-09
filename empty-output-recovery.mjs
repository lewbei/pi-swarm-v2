const READ_ONLY_BUILTIN_TOOLS = new Set(["find", "grep", "ls", "read"]);

const retry = reason => Object.freeze({ decision: "RETRY", reason });
const stop = reason => Object.freeze({ decision: "STOP_UNRESOLVED", reason });

function nonemptyString(value) {
  return typeof value === "string" && value.trim().length > 0;
}

/**
 * Decide whether a successful model request with no assistant text may be
 * retried. Tool execution is unknown unless the caller supplies complete,
 * identity-matched lifecycle evidence. Raw arguments and results are never
 * needed or accepted by this policy.
 */
export function decideEmptyOutputRecovery({ toolExecutions, telemetryComplete } = {}) {
  if (telemetryComplete !== true || !Array.isArray(toolExecutions)) {
    return stop("tool_execution_telemetry_incomplete");
  }

  if (toolExecutions.length === 0) return retry("no_tool_execution_started");

  const seenIds = new Set();
  for (const execution of toolExecutions) {
    if (!execution || typeof execution !== "object" || Array.isArray(execution)
      || Object.keys(execution).some(key => ![
        "startToolCallId", "endToolCallId", "startToolName", "endToolName", "outcome", "toolProvenance",
      ].includes(key))) {
      return stop("tool_execution_record_invalid");
    }

    const { startToolCallId, endToolCallId, startToolName, endToolName, outcome, toolProvenance } = execution;
    if (!nonemptyString(startToolCallId) || !nonemptyString(startToolName)) {
      return stop("tool_execution_start_identity_missing");
    }
    if (!nonemptyString(endToolCallId) || !nonemptyString(endToolName) || !["COMPLETED", "FAILED"].includes(outcome)) {
      return stop("tool_execution_completion_unknown");
    }
    if (startToolCallId !== endToolCallId || startToolName !== endToolName) {
      return stop("tool_execution_identity_mismatch");
    }
    if (seenIds.has(startToolCallId)) return stop("tool_execution_identity_reused");
    seenIds.add(startToolCallId);

    if (toolProvenance !== "TRUSTED_BUILTIN_READ_ONLY" || !READ_ONLY_BUILTIN_TOOLS.has(startToolName)) {
      return stop("tool_execution_not_proven_read_only");
    }
  }

  return retry("completed_trusted_read_only_tool_activity");
}
