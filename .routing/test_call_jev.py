"""Offline tests for call_jev.py: python3 .routing/test_call_jev.py"""
import contextlib
import hashlib
import http.client
import io
import json
import os
import sys
import tempfile
import unittest
import urllib.error
from pathlib import Path
from unittest import mock

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import call_jev  # noqa: E402

POLICY, MODELS = call_jev.load_routing_config(HERE)
QUESTIONS = POLICY["jev"]["questions"]
KEY = "sk-test-SECRET123"
QUOTED = 'sk-a"b\\c'  # repr and JSON both escape it


def choice(qid, pick, prob=1.0, conf=1.0):
    labels = list(QUESTIONS[qid]["criteria"])
    probs = dict.fromkeys(labels, 0.0)
    probs[pick] = prob
    probs[next(x for x in labels if x != pick)] = 1 - prob
    return {"type": "choice", "choice": pick, "confidence": conf, "probabilities": probs}


def answers(**over):
    """A clean standard-risk delivery feature; override a noul by value, a choice by label or dict."""
    out = {qid: {"type": "noul", "noul": 0.02} for qid, q in QUESTIONS.items() if q["type"] == "noul"}
    for qid, pick in (("task_type", "feature"), ("work_mode", "delivery"), ("testing_mode", "test_with_change")):
        out[qid] = choice(qid, pick)
    for qid, value in over.items():
        if isinstance(value, dict):
            out[qid] = value
        elif isinstance(value, str):
            out[qid] = choice(qid, value)
        else:
            out[qid] = {"type": "noul", "noul": value}
    return out


class Decision(unittest.TestCase):
    def decide(self, a=None, flags=None, floor=None):
        return call_jev.evaluate_decision(answers() if a is None else a, flags or {}, POLICY, floor)

    def check(self, result, status, risk, *rules):
        self.assertEqual((result["status"], result["risk"]), (status, risk), result["reasons"])
        for rule in rules:
            self.assertIn(rule, result["decision_rule_ids"])

    def test_ready(self):
        r = self.decide()
        self.check(r, "READY_FOR_PREFLIGHT", "standard", "CLS-3", "CLS-10")
        self.assertEqual((r["workflow_id"], r["mode"], r["testing_mode"], r["task_type"]),
                         ("standard", "delivery", "test_with_change", "feature"))
        self.assertEqual(self.decide(answers(work_mode="exploration"))["workflow_id"], "exploration")
        for result in (r, call_jev.evaluate_decision(None, {}, POLICY)):
            self.assertIs(result["ver3_guards_evaluated"], False)

    def test_cls1_invalid_response(self):
        def broken(qid, value):
            a = answers()
            a[qid] = value
            return a

        missing = answers()
        del missing["needs_context"]
        flat = choice("task_type", "feature")
        flat["probabilities"]["docs"] = 0.5
        not_argmax = choice("task_type", "feature", prob=0.3)
        unhashable = dict(choice("task_type", "feature"), choice=["feature"])
        no_confidence = dict(choice("task_type", "feature"), confidence=None)
        cases = [None, missing, broken("needs_context", {"noul": float("nan")}),
                 broken("needs_context", {"noul": 1.5}), broken("needs_context", {"noul": True}),
                 broken("task_type", dict(choice("task_type", "feature"), choice="nope")),
                 broken("task_type", flat), broken("task_type", not_argmax),
                 broken("task_type", unhashable), broken("task_type", no_confidence)]
        for case in cases:
            r = call_jev.evaluate_decision(case, {}, POLICY)
            self.check(r, "BLOCKED", None, "CLS-1")
            self.assertIsNone(r["workflow_id"])

    def test_cls1_huge_int_is_blocked_not_raised(self):
        for huge in (10**400, -10**400):
            for case in (answers(data_sensitive=huge),
                         answers(task_type=choice("task_type", "feature", conf=huge)),
                         answers(task_type=dict(choice("task_type", "feature"), probabilities=dict.fromkeys(
                             QUESTIONS["task_type"]["criteria"], huge)))):
                self.check(call_jev.evaluate_decision(case, {}, POLICY), "BLOCKED", None, "CLS-1")

    def test_cls2_high(self):
        for r in (self.decide(answers(data_sensitive=0.8)), self.decide(flags={"security_sensitive": True})):
            self.check(r, "READY_FOR_PREFLIGHT", "high", "CLS-2")
            self.assertEqual((r["workflow_id"], r["provisional_risk"]), ("high", False))

    def test_cls2b_gray_band(self):
        r = self.decide(answers(shared_core_change=0.11), {"shared_core_change": False})
        self.check(r, "NEEDS_CONTEXT", "high", "CLS-2b", "CLS-7")
        self.assertTrue(r["provisional_risk"])
        self.assertIsNone(r["workflow_id"])
        self.check(self.decide(answers(shared_core_change=0.1)), "READY_FOR_PREFLIGHT", "standard")

    def test_cls2c_floor_only_raises(self):
        self.check(self.decide(floor="high"), "READY_FOR_PREFLIGHT", "high", "CLS-2c")
        self.check(self.decide(answers(data_sensitive=0.9), floor="minor"), "READY_FOR_PREFLIGHT", "high")

    def test_cls3_minor_vs_standard(self):
        verified = {"minor_scope_verified": True}
        eligible = answers(minor_eligible=0.95)
        r = self.decide(eligible, verified)
        self.check(r, "READY_FOR_PREFLIGHT", "minor", "CLS-3")
        self.assertEqual(r["workflow_id"], "minor")
        self.check(self.decide(eligible), "READY_FOR_PREFLIGHT", "standard")
        self.check(self.decide(answers(minor_eligible=0.94), verified), "READY_FOR_PREFLIGHT", "standard")
        self.check(self.decide(answers(minor_eligible=0.99, needs_design=0.5), verified),
                   "READY_FOR_PREFLIGHT", "standard", "CLS-3b")
        self.check(self.decide(eligible, dict(verified, changes_user_flow=True)),
                   "READY_FOR_PREFLIGHT", "standard", "CLS-3b")

    def test_cls4_low_probability_or_confidence(self):
        for qid, pick in (("task_type", "feature"), ("work_mode", "delivery"), ("testing_mode", "test_first")):
            for weak in (choice(qid, pick, prob=0.79), choice(qid, pick, conf=0.69)):
                r = self.decide(answers(**{qid: weak}))
                self.check(r, "NEEDS_CONTEXT", "standard", "CLS-4")
            at_min = choice(qid, pick, prob=0.8, conf=0.7)
            self.check(self.decide(answers(**{qid: at_min})), "READY_FOR_PREFLIGHT", "standard")
        r = self.decide(answers(task_type=choice("task_type", "mixed", conf=0.5)))
        self.assertNotIn("CLS-8", r["decision_rule_ids"])

    def test_cls5_other(self):
        for over in ({"task_type": "other"}, {"work_mode": "other"}):
            self.check(self.decide(answers(**over)), "NOT_APPLICABLE", "standard", "CLS-5")

    def test_cls6_emergency(self):
        a = answers(work_mode="emergency")
        r = self.decide(a)
        self.check(r, "NEEDS_CONTEXT", "standard", "CLS-6")
        self.assertIsNone(r["mode"])
        r = self.decide(a, {"active_incident_related_to_task": True})
        self.check(r, "READY_FOR_PREFLIGHT", "standard")
        self.assertEqual((r["mode"], r["workflow_id"]), ("emergency", "emergency"))

    def test_cls7_context(self):
        self.check(self.decide(answers(needs_context=0.2)), "READY_FOR_PREFLIGHT", "standard")
        self.check(self.decide(answers(needs_context=0.21)), "NEEDS_CONTEXT", "standard", "CLS-7")
        self.check(self.decide(flags={"needs_context": True}), "NEEDS_CONTEXT", "standard", "CLS-7")
        r = self.decide(answers(task_type="analysis"))
        self.check(r, "NEEDS_CONTEXT", "standard", "CLS-7b")
        self.check(self.decide(answers(task_type="analysis", work_mode="exploration")),
                   "READY_FOR_PREFLIGHT", "standard")

    def test_cls8_mixed_and_cls9_testing(self):
        self.check(self.decide(answers(task_type="mixed")), "NEEDS_DECOMPOSITION", "standard", "CLS-8")
        self.check(self.decide(answers(testing_mode="needs_context")), "NEEDS_CONTEXT", "standard", "CLS-9")

    def test_bad_trusted_input_is_rejected(self):
        for flags, floor in (({"security_sensitve": True}, None), ({"data_sensitive": "true"}, None),
                             ([], None), ({}, "critical")):
            with self.assertRaises(ValueError):
                call_jev.evaluate_decision(answers(), flags, POLICY, floor)


class Cli(unittest.TestCase):
    def run_main(self, argv, state=None, key=KEY, urlopen=None):
        with tempfile.TemporaryDirectory() as d:
            if state is not None:
                path = Path(d, "state.json")
                path.write_text(json.dumps(state), encoding="utf-8")
                argv = ["--state", str(path), *argv]
            env = {} if key is None else {MODELS["router"]["api_key_env"]: key}
            out, err = io.StringIO(), io.StringIO()
            with mock.patch.dict(os.environ, env, clear=True), \
                    mock.patch("urllib.request.urlopen", urlopen or mock.Mock(side_effect=AssertionError("network"))), \
                    contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                code = call_jev.main(argv)
        for secret in filter(None, (KEY, key)):
            for form in (secret, repr(secret)[1:-1], json.dumps(secret, ensure_ascii=False)[1:-1]):
                self.assertNotIn(form, out.getvalue() + err.getvalue())
        return code, out.getvalue(), err.getvalue()

    def test_payload_and_digest(self):
        state = {"task": "교육용 게임", "context": {"b": 1, "a": 2}}
        payload, digest = call_jev.build_payload(state, POLICY, MODELS)
        self.assertEqual(payload, {"model": MODELS["router"]["model"], "state": state, "questions": QUESTIONS})
        self.assertEqual(len(payload["questions"]), 14)
        canonical = '{"context": {"a": 2, "b": 1}, "task": "교육용 게임"}'
        self.assertEqual(digest, hashlib.sha256(canonical.encode("utf-8")).hexdigest())

    def test_dry_run_needs_no_key_or_network(self):
        self.assertEqual(self.run_main(["--dry-run"], key=None)[0], 0)
        code, out, _ = self.run_main(["--dry-run", "--json"], {"task": "t"})
        self.assertEqual(code, 0)
        self.assertEqual(len(json.loads(out)["payload"]["questions"]), 14)

    def test_bad_input_exits_2(self):
        for state in ({"context": {}}, {"task": "t", "context": {"verified_flags": {"typo": True}}},
                      {"task": f"leak {KEY}"}, {"task": 123}, {"task": []}, {"task": ["t"]}, {"task": "  "}):
            self.assertEqual(self.run_main(["--dry-run", "--json"], state)[0], 2, state)

    def test_key_in_input_never_reaches_output(self):
        state = {"task": "t", "context": {"verified_flags": {KEY: True}}}
        code, _, err = self.run_main(["--dry-run", "--json"], state)
        self.assertEqual(code, 2)
        self.assertIn("SAFE-3", err)
        # JSON escaping must not hide the key from the check
        code, out, err = self.run_main(["--dry-run", "--json"], {"task": QUOTED}, key=QUOTED)
        self.assertEqual((code, out), (2, ""), err)

    def test_paths_and_error_bodies_are_never_printed(self):
        missing = str(HERE / "no-such-dir" / QUOTED)
        code, _, err = self.run_main(["--dry-run", "--trusted-flags", missing], key=QUOTED)
        self.assertEqual(code, 2)
        self.assertIn("cannot read --trusted-flags", err)
        self.assertNotIn("no-such-dir", err)

        body = io.BytesIO(json.dumps({"token": QUOTED}).encode())
        failure = urllib.error.HTTPError("u", 401, "no", {}, body)
        code, _, err = self.run_main([], {"task": "t"}, key=QUOTED, urlopen=mock.Mock(side_effect=failure))
        self.assertEqual(code, 1)
        self.assertIn("HTTP 401", err)

        urlopen = mock.Mock(return_value=io.BytesIO(json.dumps({"answers": answers()}).encode()))
        code, _, err = self.run_main(["--output", missing], {"task": "t"}, key=QUOTED, urlopen=urlopen)
        self.assertEqual(code, 1)
        self.assertIn("cannot write --output", err)
        self.assertNotIn("no-such-dir", err)

    def test_an_error_quoting_the_key_is_masked(self):
        leak = ValueError(f"{QUOTED} {QUOTED!r} {json.dumps(QUOTED)}")
        with mock.patch.object(call_jev, "_check_trusted", side_effect=leak):
            code, _, err = self.run_main(["--dry-run"], key=QUOTED)
        self.assertEqual(code, 2)
        self.assertIn("***", err)

    def test_response_reflecting_the_key_is_rejected(self):
        for body in ({"model": KEY, "answers": answers()}, {"answers": answers(), "usage": {KEY: 1}}):
            urlopen = mock.Mock(return_value=io.BytesIO(json.dumps(body).encode()))
            with tempfile.TemporaryDirectory() as d:
                saved = Path(d, "out.json")
                code, out, err = self.run_main(["--json", "--output", str(saved)], {"task": "t"}, urlopen=urlopen)
                self.assertFalse(saved.exists())
            self.assertEqual((code, out), (1, ""))
            self.assertIn("SAFE-3", err)

    def test_call_saves_decision_without_key(self):
        body = json.dumps({"model": "jev-x", "answers": answers(), "usage": {}}).encode()
        urlopen = mock.Mock(return_value=io.BytesIO(body))
        state = {"task": "t", "context": {"verified_flags": {"security_sensitive": True}}}
        with tempfile.TemporaryDirectory() as d:
            saved = Path(d, "out.json")
            code, _, _ = self.run_main(["--output", str(saved)], state, urlopen=urlopen)
            text = saved.read_text(encoding="utf-8")
        self.assertEqual(code, 0)
        self.assertNotIn(KEY, text)
        result = json.loads(text)
        self.assertEqual((result["status"], result["risk"], result["router_actual_model"]),
                         ("READY_FOR_PREFLIGHT", "high", "jev-x"))
        req = urlopen.call_args.args[0]
        router = MODELS["router"]
        self.assertEqual((req.full_url, req.get_method()), (router["base_url"] + router["endpoint"], "POST"))
        self.assertEqual(req.unredirected_hdrs["Authorization"], f"Bearer {KEY}")

    def test_unwritable_output_keeps_the_result_on_stdout(self):
        body = json.dumps({"answers": answers()}).encode()
        code, out, err = self.run_main(["--output", str(HERE / "no-such-dir" / "x.json")], {"task": "t"},
                                       urlopen=mock.Mock(return_value=io.BytesIO(body)))
        self.assertEqual(code, 1)
        self.assertIn('"status": "READY_FOR_PREFLIGHT"', out)
        self.assertIn("cannot write", err)

    def test_router_failures_never_show_the_key(self):
        echo = urllib.error.HTTPError("u", 401, "no", {}, io.BytesIO(f"bad token {KEY}".encode()))
        for failure, shown in ((echo, "HTTP 401"), (urllib.error.URLError(f"down {KEY}"), "URLError"),
                               (http.client.BadStatusLine(f"bad {KEY}"), "BadStatusLine")):
            code, _, err = self.run_main([], {"task": "t"}, urlopen=mock.Mock(side_effect=failure))
            self.assertEqual(code, 1)
            self.assertIn(shown, err)
        self.assertEqual(self.run_main([], {"task": "t"}, key=None)[0], 1)
        self.assertEqual(self.run_main([], {"task": "t"}, key=f"{KEY}\nx")[0], 1)


if __name__ == "__main__":
    unittest.main()
