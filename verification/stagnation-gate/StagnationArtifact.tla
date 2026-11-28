---- MODULE StagnationArtifact ----
EXTENDS Naturals, Sequences, TLC

\* Formal check of the llm_judge_reject path in stagnationState.
\*
\* IncludeArtifact = TRUE  maps to the live code before the fix: the gate key
\*   carries reviewedArtifact: revision.artifactSha256, which changes on every
\*   re-review, so repeatedProgress never fires.
\* IncludeArtifact = FALSE maps to the fix: the gate key keeps the high-water
\*   passedChecks and failureStage only, so a repeated judge rejection repeats
\*   a state and the branch stagnates.
\*
\* Every revision here is a failed checks run that the verifier rejected. No
\* progress is made in passedChecks or failureStage. The model covers only this
\* projection; worker failure, criteria catalogs and SDK-module runs are out.

CONSTANT IncludeArtifact

VARIABLES hist, stagnant, terminal, expansion

vars == <<hist, stagnant, terminal, expansion>>

MaxExpansions == 6
MaxStagnant == 2
JudgeKey == "judge_reject"
ArtifactKeys == {"art" \o ToString(i) : i \in 1..MaxExpansions}
Keys == {JudgeKey} \cup ArtifactKeys

\* Transcribed from repeatedProgress(history) in pi_swarm.mjs.
RepeatedProgress(h) ==
  \E p \in 1..(Len(h) \div 2) :
    \A i \in 1..p : h[Len(h) - p + i] = h[Len(h) - 2 * p + i]

TypeOK ==
  /\ hist \in Seq(Keys)
  /\ stagnant \in 0..MaxStagnant
  /\ terminal \in {"RUNNING", "STAGNATED", "INTERRUPTED"}
  /\ expansion \in 0..MaxExpansions

Init ==
  /\ hist = <<>>
  /\ stagnant = 0
  /\ terminal = "RUNNING"
  /\ expansion = 0

Revise ==
  /\ terminal = "RUNNING"
  /\ expansion < MaxExpansions
  /\ LET key == IF IncludeArtifact THEN "art" \o ToString(expansion + 1) ELSE JudgeKey
         nextHist == Append(hist, key)
         repeated == RepeatedProgress(nextHist)
         nextStag == IF repeated THEN stagnant + 1 ELSE 0
         nextTerminal ==
           IF nextStag >= MaxStagnant THEN "STAGNATED"
           ELSE IF expansion + 1 = MaxExpansions THEN "INTERRUPTED"
           ELSE "RUNNING"
     IN /\ hist' = nextHist
        /\ stagnant' = nextStag
        /\ expansion' = expansion + 1
        /\ terminal' = nextTerminal

Done ==
  /\ terminal \in {"STAGNATED", "INTERRUPTED"}
  /\ UNCHANGED vars

Next == Done \/ Revise

Spec == Init /\ [][Next]_vars

NoCeilingBeforeStagnation == terminal /= "INTERRUPTED"

====
