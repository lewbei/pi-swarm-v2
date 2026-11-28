---- MODULE Stagnation ----
EXTENDS Naturals, Sequences, TLC

\* Formal check of the branch revision loop in pi_swarm.mjs.
\*
\* Property (NoCeilingBeforeStagnation): a branch whose measured progress never
\* improves past its best earlier value must reach STAGNATED before it reaches
\* the expansion ceiling.
\*
\* Harm if broken: a regressed R2 produces a fresh gate key, repeatedProgress
\* never fires, and the branch spends R3..R6 on a problem it already failed.
\* Commit cdd91d5 fixed this by folding highWaterPassedChecks into the key.
\*
\* Hold = TRUE  maps to the current stagnationState, which uses
\*              revision.sprReward.highWaterPassedChecks.
\* Hold = FALSE maps to the pre-cdd91d5 projection, which used the raw current
\*              passedChecks value. It is the negative control: the property
\*              must break there or the check proves nothing.
\*
\* Coverage: the high-water key, repeatedProgress, the 8-entry window, the
\* stagnantExpansionCount reset, and the STAGNATED-before-INTERRUPTED order.
\* Worker/verifier failure, criteria catalogs, UNKNOWN checks, SDK-module runs,
\* multi-tree replanning and provider retries are held out of this model.

CONSTANT Hold

VARIABLES hist, high, stagnant, terminal, expansion

vars == <<hist, high, stagnant, terminal, expansion>>

MaxExpansions == 6
MaxStagnant == 2
Alphabet == 0..3
EndStates == {"STAGNATED", "INTERRUPTED"}

\* Period repetition transcribed from repeatedProgress(history) in pi_swarm.mjs.
\* TLA+ sequences are 1-indexed; the runtime uses slice(-period).
RepeatedProgress(h) ==
  \E p \in 1..(Len(h) \div 2) :
    \A i \in 1..p : h[Len(h) - p + i] = h[Len(h) - 2 * p + i]

TypeOK ==
  /\ hist \in Seq(Alphabet)
  /\ high \in Alphabet
  /\ stagnant \in 0..MaxStagnant
  /\ terminal \in {"RUNNING"} \cup EndStates
  /\ expansion \in 0..MaxExpansions

Init ==
  /\ hist = <<>>
  /\ high = 0
  /\ stagnant = 0
  /\ terminal = "RUNNING"
  /\ expansion = 0

\* Restrict to non-improving input sequences: after the first revision no
\* value beats the running high-water mark. This is the regressed-R2 shape.
Revise(v) ==
  /\ terminal = "RUNNING"
  /\ expansion < MaxExpansions
  /\ v \in Alphabet
  /\ expansion = 0 \/ v <= high
  /\ LET newHigh == IF v > high THEN v ELSE high
         key == IF Hold THEN newHigh ELSE v
         nextHist == Append(hist, key)
         repeated == RepeatedProgress(nextHist)
         nextStag == IF repeated THEN stagnant + 1 ELSE 0
         nextExpansion == expansion + 1
         nextTerminal ==
           IF nextStag >= MaxStagnant THEN "STAGNATED"
           ELSE IF nextExpansion = MaxExpansions THEN "INTERRUPTED"
           ELSE "RUNNING"
     IN /\ hist' = nextHist
        /\ high' = newHigh
        /\ stagnant' = nextStag
        /\ expansion' = nextExpansion
        /\ terminal' = nextTerminal

Done ==
  /\ terminal \in EndStates
  /\ UNCHANGED vars

Next == Done \/ \E v \in Alphabet : Revise(v)

Spec == Init /\ [][Next]_vars

NoCeilingBeforeStagnation == terminal /= "INTERRUPTED"

====
