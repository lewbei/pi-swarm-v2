const ALL_BRANCH_IDS = Object.freeze(["A", "B", "C", "D"]);

export function readBranchConfiguration(raw = process.env.PI_SWARM_BRANCH_COUNT) {
  const value = raw === undefined ? "4" : String(raw).trim();
  if (value !== "1" && value !== "4") {
    throw new Error("PI_SWARM_BRANCH_COUNT must be 1 or 4");
  }
  const count = Number(value);
  return Object.freeze({ count, ids: Object.freeze(ALL_BRANCH_IDS.slice(0, count)) });
}
