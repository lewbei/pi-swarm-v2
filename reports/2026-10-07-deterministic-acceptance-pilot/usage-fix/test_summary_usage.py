"""Regression at the supporting report-consumption seam; no provider calls."""
import importlib.util
import hashlib
import json
import sys
import unittest
from pathlib import Path

FOLDER = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(FOLDER))
spec = importlib.util.spec_from_file_location('summary_final', FOLDER/'summarize-final.py')
summary = importlib.util.module_from_spec(spec)
spec.loader.exec_module(summary)


class UsageAggregationRegression(unittest.TestCase):
    def test_real_partial_attempt_keeps_native_positive_subtotal(self):
        attempt = json.loads((FOLDER/'live/Q1-repeat1-1.json').read_text())
        self.assertEqual(len(attempt['requests']), 2)
        self.assertEqual(attempt['requests'][0]['providerUsage'], [])
        native = attempt['requests'][1]['providerUsage'][0]
        self.assertEqual(native['prompt_tokens'], 2518)
        self.assertEqual(native['completion_tokens'], 151)
        expected = 2518 + 151
        self.assertEqual(native['total_tokens'], expected)
        self.assertIsNone(attempt['usage']['tokens'])
        self.assertEqual(attempt['usage']['measuredPositiveTokenSubtotal'], expected)

        result = summary.aggregate_usage([attempt])
        self.assertIsNone(result['tokens'])
        self.assertEqual(result['availableTokenSubtotal'], expected)
        self.assertEqual(result['tokenReason'], 'Not all attempts have native usage')

    def test_complete_native_usage_retains_total_without_double_counting(self):
        attempt = {'usage': {'tokens': 2669, 'measuredPositiveTokenSubtotal': 2669}}
        result = summary.aggregate_usage([attempt])
        self.assertEqual(result, {'tokens': 2669, 'availableTokenSubtotal': 2669,
                                  'tokenReason': None})

    def test_mixed_coverage_preserves_both_available_subtotals(self):
        partial = json.loads((FOLDER/'live/Q1-repeat1-1.json').read_text())
        complete = {'usage': {'tokens': 2669, 'measuredPositiveTokenSubtotal': 2669}}
        result = summary.aggregate_usage([partial, complete])
        self.assertIsNone(result['tokens'])
        self.assertEqual(result['availableTokenSubtotal'], 5338)
        self.assertEqual(result['tokenReason'], 'Not all attempts have native usage')

    def test_missing_native_usage_stays_unknown(self):
        attempt = {'usage': {'tokens': None, 'measuredPositiveTokenSubtotal': None}}
        result = summary.aggregate_usage([attempt])
        self.assertIsNone(result['tokens'])
        self.assertEqual(result['availableTokenSubtotal'], 0)
        self.assertEqual(result['tokenReason'], 'Not all attempts have native usage')

    def test_original_frozen_inputs_and_actual_trace_are_unchanged(self):
        before = json.loads((FOLDER/'usage-fix/before.json').read_text())
        for filename, expected in before['files'].items():
            with self.subTest(filename=filename):
                self.assertEqual(hashlib.sha256(Path(filename).read_bytes()).hexdigest(), expected)


if __name__ == '__main__':
    unittest.main()
