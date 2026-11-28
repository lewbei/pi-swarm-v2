export const title = "Branch revision loop: stagnation gate";

export const state = (v) => {
  if (v.terminal === "STAGNATED") return "Branch stagnated before the ceiling";
  if (v.terminal === "INTERRUPTED") return "Expansion ceiling reached";
  if (v.expansion === 0) return "Ready for revision 1";
  return `Revision ${v.expansion} finished`;
};

export const step = (action, from, to) => {
  if (action === "Revise") {
    if (to.terminal === "STAGNATED") return "a repeated progress state stops the branch";
    if (to.terminal === "INTERRUPTED") return "the sixth revision ends at the ceiling";
    return "a revision finishes";
  }
  return "the finished branch waits";
};

export const group = (v) => (v.terminal === "RUNNING" ? "Working" : "Closed");

export const colors = {
  Working: "blue",
  Closed: "orange",
};
