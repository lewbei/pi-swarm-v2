import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from evaluator import (FOLDER, evaluate_records, decide, seal, evaluate_case,
                       make_scope, fingerprint)


I = lambda n: {"type": "int", "value": str(n)}
L = lambda *v: {"type": "list", "items": list(v)}
CATALOG = [{"caseId": "duplicate", "args": [L(I(2), I(2), I(3))],
            "expected": I(5), "family": "worked"}]
ROW = {"caseId": "duplicate", "invoked": True, "actual": I(5),
       "postArgs": CATALOG[0]["args"], "exception": None}


def envelope(rows=None):
    return {"schemaVersion": 1, "complete": True, "rows": [copy.deepcopy(ROW)] if rows is None else rows,
            "loadException": None}


class CompletionTests(unittest.TestCase):
    def observe(self, value, **kwargs):
        return evaluate_records(CATALOG, json.dumps(value), 0, **kwargs)

    def test_complete_correct_results_pass(self):
        x = self.observe(envelope())
        self.assertEqual(x["status"], "PASS")
        self.assertEqual((x["completed"], x["required"]), (1, 1))

    def test_zero_exit_and_pass_text_do_not_pass(self):
        for text in ("", "PASS 1/1", json.dumps(envelope()) + "\nPASS"):
            self.assertNotEqual(evaluate_records(CATALOG, text, 0)["status"], "PASS")

    def test_missing_duplicate_extra_and_partial_rows_do_not_pass(self):
        other = dict(ROW, caseId="foreign")
        for rows in ([], [ROW, ROW], [ROW, other], [other]):
            with self.subTest(rows=rows):
                x = self.observe(envelope(rows))
                self.assertEqual(x["status"], "UNKNOWN")
                self.assertTrue(x["completionErrors"])

    def test_incomplete_flag_and_nonzero_exit_cannot_pass(self):
        self.assertEqual(self.observe(dict(envelope(), complete=False))["status"], "UNKNOWN")
        self.assertEqual(evaluate_records(CATALOG, json.dumps(envelope()), 2)["status"], "UNKNOWN")

    def test_wrong_result_is_complete_fail_with_executed_witness(self):
        x = self.observe(envelope([dict(ROW, actual=I(7))]))
        self.assertEqual(x["status"], "FAIL")
        self.assertEqual(x["failures"][0]["input"], CATALOG[0]["args"])
        self.assertEqual(x["failures"][0]["expected"], I(5))
        self.assertEqual(x["failures"][0]["actual"], I(7))
        self.assertTrue(x["failures"][0]["invoked"])

    def test_input_mutation_and_bool_int_confusion_fail(self):
        for row in (dict(ROW, postArgs=[L(I(2), I(3))]),
                    dict(ROW, actual={"type": "bool", "value": True})):
            self.assertEqual(self.observe(envelope([row]))["status"], "FAIL")

    def test_syntax_load_failure_is_complete_fail_without_execution_claim(self):
        error = {"type": "SyntaxError", "message": "'(' was never closed"}
        row = dict(ROW, invoked=False, actual=None, exception=error)
        x = self.observe(dict(envelope([row]), loadException=error))
        self.assertEqual(x["status"], "FAIL")
        self.assertEqual(x["completed"], 1)
        self.assertFalse(x["failures"][0]["invoked"])
        self.assertEqual(x["failures"][0]["exception"], error)

    def test_per_case_exception_is_complete_fail(self):
        row = dict(ROW, actual=None, exception={"type": "ValueError", "message": "bad value"})
        x = self.observe(envelope([row]))
        self.assertEqual(x["status"], "FAIL")
        self.assertTrue(x["failures"][0]["invoked"])

    def test_truncation_or_runtime_failure_cannot_pass(self):
        for kwargs in ({"output_limited": True}, {"execution_error": "timeout"}):
            self.assertEqual(self.observe(envelope(), **kwargs)["status"], "UNKNOWN")

    def test_missing_load_exception_field_and_boolean_schema_do_not_pass(self):
        missing = envelope()
        del missing["loadException"]
        self.assertEqual(self.observe(missing)["status"], "UNKNOWN")
        self.assertEqual(self.observe(dict(envelope(), schemaVersion=True))["status"], "UNKNOWN")


SCOPE = {"caseId": "Q2", "treeId": "T1", "branchId": "A", "revisionId": "A1",
         "taskSha256": "1" * 64, "artifactSha256": "2" * 64,
         "catalogSha256": "3" * 64, "checkerSha256": "4" * 64}


def receipt(status="PASS"):
    value = evaluate_records(CATALOG, json.dumps(envelope()), 0)
    value.update({"scope": copy.deepcopy(SCOPE), "scopeAfter": copy.deepcopy(SCOPE),
                  "evidenceIntegrity": True})
    if status != "PASS":
        value["status"] = status
        if status == "FAIL":
            value["failures"] = [{"criteria": ["wrong_result_or_type"]}]
            value["outcomes"][0]["passed"] = False
    return seal(value)


def review(decision="ACCEPT", **kwargs):
    return {"decision": decision, **{k: SCOPE[k] for k in ("treeId", "branchId", "revisionId", "artifactSha256")},
            "evidence": ["Recorded checks pass"], "blockers": [], **kwargs}


class AuthorityTests(unittest.TestCase):
    def test_exact_accept_required_by_current_but_not_candidate(self):
        x = decide(SCOPE, receipt(), review())
        self.assertEqual((x["current"], x["candidate"]), ("ACCEPT", "WOULD_ACCEPT"))
        for diagnosis in (None, review("UNKNOWN"), review("REJECT"), review(formatError=True),
                          review(protocolFailure=True), review(artifactSha256="f" * 64)):
            with self.subTest(diagnosis=diagnosis):
                x = decide(SCOPE, receipt(), diagnosis)
                self.assertEqual(x["candidate"], "WOULD_ACCEPT")
                self.assertNotEqual(x["current"], "ACCEPT")

    def test_accept_cannot_override_failed_or_absent_checks(self):
        for status, expected in (("FAIL", "REJECT"), ("NOT_RUN", "UNKNOWN"), ("UNKNOWN", "UNKNOWN")):
            x = decide(SCOPE, receipt(status), review())
            self.assertEqual(x["candidate"], expected)
            self.assertNotEqual(x["current"], "ACCEPT")

    def test_tampered_receipt_and_each_stale_scope_binding_authorize_neither(self):
        x = receipt()
        x["required"] += 1
        self.assertEqual(decide(SCOPE, x, review())["candidate"], "UNKNOWN")
        for field in SCOPE:
            x = receipt()
            x["scope"][field] = "foreign"
            x["scopeAfter"][field] = "foreign"
            seal(x)
            verdict = decide(SCOPE, x, review())
            self.assertEqual((verdict["current"], verdict["candidate"]), ("UNKNOWN", "UNKNOWN"))

    def test_resealed_incomplete_duplicate_and_failed_outcomes_cannot_pass(self):
        for outcomes in ([], [dict(ROW, passed=False)],
                         [dict(ROW, passed=True), dict(ROW, passed=True)]):
            x = receipt()
            x["outcomes"] = outcomes
            seal(x)
            verdict = decide(SCOPE, x, review())
            self.assertEqual((verdict["current"], verdict["candidate"]), ("UNKNOWN", "UNKNOWN"))

    def test_declared_accept_without_supporting_evidence_cannot_pass_current(self):
        for diagnosis in (review(evidence=[]), review(blockers=["unresolved requirement"]),
                          review(evidence=[""]), review(evidence=None)):
            x = decide(SCOPE, receipt(), diagnosis)
            self.assertNotEqual(x["current"], "ACCEPT")
            self.assertEqual(x["candidate"], "WOULD_ACCEPT")


class OuterBindingTests(unittest.TestCase):
    def temporary_item(self, directory, task=None, source=None):
        workspace = Path(directory)
        (workspace / "task.md").write_text(task or "Implement sum_unique(values) in solution.py using only the Python standard library.")
        (workspace / "solution.py").write_text(source or "raise RuntimeError('Outer evaluator must not execute me')\n")
        return {"id": "synthetic", "identity": {"treeId": "CONTROL", "branchId": "A", "revisionId": "A1"},
                "workspace": directory, "artifactSha256": fingerprint(directory)}

    def test_outer_evaluator_never_imports_candidate(self):
        with tempfile.TemporaryDirectory(dir=FOLDER) as directory:
            item = self.temporary_item(directory)
            execution = {"stdout": json.dumps(envelope()), "exitCode": 0}
            x = evaluate_case(item, CATALOG, execution)
            self.assertEqual(x["status"], "PASS")
            self.assertEqual(x["execution"], execution)
            self.assertEqual(x["scope"]["artifactSha256"], item["artifactSha256"])

    def test_task_or_artifact_change_between_execution_and_receipt_is_unknown(self):
        for file in ("task.md", "solution.py"):
            with tempfile.TemporaryDirectory(dir=FOLDER) as directory:
                item = self.temporary_item(directory)
                scope = make_scope(item, CATALOG)
                (Path(directory) / file).write_text("# changed after execution\n")
                x = evaluate_case(item, CATALOG, {"stdout": json.dumps(envelope()), "exitCode": 0}, scope=scope)
                self.assertEqual(x["status"], "UNKNOWN")
                self.assertFalse(x["evidenceIntegrity"])
                self.assertEqual(decide(scope, x, review())["candidate"], "UNKNOWN")

    def test_explanation_requirement_comes_from_task(self):
        with tempfile.TemporaryDirectory(dir=FOLDER) as directory:
            item = self.temporary_item(directory, task="Implement sum_unique(values) and explain in answer.txt.")
            x = evaluate_case(item, CATALOG, {"stdout": json.dumps(envelope()), "exitCode": 0})
            self.assertEqual(x["status"], "FAIL")
            self.assertIn("missing_required_explanation", x["failures"][0]["criteria"])

    def test_inspected_nonstdlib_import_violates_source_constraint(self):
        with tempfile.TemporaryDirectory(dir=FOLDER) as directory:
            item = self.temporary_item(directory, source="import nonexistent_pilot_dependency\n")
            x = evaluate_case(item, CATALOG, {"stdout": json.dumps(envelope()), "exitCode": 0})
            self.assertEqual(x["status"], "FAIL")
            self.assertIn("non_stdlib_import", x["failures"][0]["criteria"])

    def test_archived_artifact_fingerprints_match_frozen_settings(self):
        start = json.loads((FOLDER / "starting-state.json").read_text())
        for item in start["cases"]:
            self.assertEqual(fingerprint(item["workspace"]), item["artifactSha256"], item["id"])


if __name__ == "__main__":
    unittest.main(verbosity=2)
