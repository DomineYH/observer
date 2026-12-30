#!/usr/bin/env python3
"""Call the Jev router once and apply decision.rules (CLS-1..CLS-10).

Usage:
  python3 .routing/call_jev.py --state state.json                  # call Jev, print the decision
  python3 .routing/call_jev.py --state - < state.json
  python3 .routing/call_jev.py --dry-run [--state state.json]      # no network, no API key
  python3 .routing/call_jev.py --state s.json --trusted-flags f.json --inherited-risk-floor high
  python3 .routing/call_jev.py --state s.json --output call.json --json

state is {"task": ..., "context": {...}}. Trusted flags default to state.context.verified_flags.
Questions and thresholds come from jev_task_routing.json, router settings from models.json.
VER-3 testing-mode guards need the evidence packet and are NOT evaluated here; the host checks them.
Each real run is one semantic call against the CLS-11 budget; no transport retry.
Exit 0 = decision made, 1 = BLOCKED or router failure, 2 = bad input.
"""
import argparse
import hashlib
import http.client
import json
import os
import sys
import urllib.error
import urllib.request
from pathlib import Path

OPTIONAL_SIGNALS = ("changes_user_flow", "touches_external_api", "needs_design", "needs_special_test")  # CLS-3b


def load_routing_config(routing_dir):
    return tuple(json.loads((Path(routing_dir) / name).read_text(encoding="utf-8"))
                 for name in ("jev_task_routing.json", "models.json"))


def build_payload(state, policy, models):
    canonical = json.dumps(state, sort_keys=True, ensure_ascii=False)
    payload = {"model": models["router"]["model"], "state": state, "questions": policy["jev"]["questions"]}
    return payload, hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _unit(v):
    # the range test alone rejects NaN and infinity; math.isfinite would overflow on a huge int
    return type(v) in (int, float) and 0 <= v <= 1


def _response_errors(answers, questions):
    """CLS-1: a missing or malformed answer is never read as zero."""
    if not isinstance(answers, dict):
        return ["answers is not an object"]
    errors = []
    for qid, q in questions.items():
        a = answers.get(qid)
        if not isinstance(a, dict):
            errors.append(f"{qid}: missing answer")
        elif q["type"] == "noul":
            if not _unit(a.get("noul")):
                errors.append(f"{qid}: noul missing or out of range")
        else:
            choice, probs = a.get("choice"), a.get("probabilities")
            if not isinstance(choice, str) or choice not in q["criteria"]:
                errors.append(f"{qid}: unknown or missing choice")
            elif not _unit(a.get("confidence")):
                errors.append(f"{qid}: confidence missing or out of range")
            elif (not isinstance(probs, dict) or set(probs) != set(q["criteria"])
                  or not all(map(_unit, probs.values())) or abs(sum(probs.values()) - 1) > 0.02):
                errors.append(f"{qid}: bad probability distribution")
            elif probs[choice] < max(probs.values()):
                errors.append(f"{qid}: choice is not the argmax")
    return errors


def _check_trusted(trusted_flags, inherited_risk_floor, policy):
    if not isinstance(trusted_flags, dict):
        raise ValueError("trusted flags must be an object")
    for key, value in trusted_flags.items():
        # a misspelled flag would silently drop a risk floor
        if key not in policy["decision"]["trusted_flags"]:
            raise ValueError(f"unknown trusted flag '{key}'")
        if value is not None and not isinstance(value, bool):
            raise ValueError(f"trusted flag '{key}' must be true, false or null")
    if inherited_risk_floor is not None and inherited_risk_floor not in policy["decision"]["risk_values"]:
        raise ValueError(f"inherited risk floor must be one of {policy['decision']['risk_values']}")


def evaluate_decision(answers, trusted_flags, policy, inherited_risk_floor=None):
    _check_trusted(trusted_flags, inherited_risk_floor, policy)
    out = {"status": "BLOCKED", "risk": None, "provisional_risk": False, "task_type": None, "mode": None,
           "testing_mode": None, "workflow_id": None, "decision_rule_ids": ["CLS-1"], "reasons": [],
           "ver3_guards_evaluated": False}
    questions = policy["jev"]["questions"]
    errors = _response_errors(answers, questions)
    if errors:
        out["reasons"] = [f"CLS-1: {e}" for e in errors]
        return out

    decision = policy["decision"]
    t, levels = decision["thresholds"], decision["risk_values"]
    rules, reasons, stops = [], [], []  # stops: (status, rule) in rule order; the first one wins

    def fire(rule, why, status=None):
        rules.append(rule)
        reasons.append(f"{rule}: {why}")
        if status:
            stops.append(status)

    noul = {qid: answers[qid]["noul"] for qid, q in questions.items() if q["type"] == "noul"}
    risk_ids = policy["jev"]["risk_question_ids"]
    top = max(noul[q] for q in risk_ids)
    flagged = [q for q in risk_ids if trusted_flags.get(q) is True]
    if flagged or top >= t["risk_high_min"]:
        risk = "high"
        fire("CLS-2", f"trusted flags {flagged}, max risk noul {top}")
    elif top > t["risk_clear_max"]:
        risk = "high"
        out["provisional_risk"] = True
        fire("CLS-2b", "unresolved risk band " + ", ".join(
            f"{q}={noul[q]}" for q in risk_ids if noul[q] > t["risk_clear_max"]))
    else:
        minor = (noul["minor_eligible"] >= t["minor_min_probability"]
                 and trusted_flags.get("minor_scope_verified") is True)
        risk = "minor" if minor else "standard"
        fire("CLS-3", f"risk={risk}")
        signals = [s for s in OPTIONAL_SIGNALS
                   if noul[s] >= t["include_optional_signal_min"] or trusted_flags.get(s) is True]
        if minor and signals:
            risk = "standard"
            fire("CLS-3b", f"optional signals {signals}")
    if inherited_risk_floor:
        risk = max(risk, inherited_risk_floor, key=levels.index)
        fire("CLS-2c", f"inherited floor {inherited_risk_floor}")

    choice = {qid: answers[qid]["choice"] for qid in policy["jev"]["required_choice_ids"]}
    weak = [qid for qid, c in choice.items()
            if answers[qid]["probabilities"][c] < t["choice_min_probability"]
            or answers[qid]["confidence"] < t["choice_min_confidence"]]
    if weak:
        fire("CLS-4", f"low probability or confidence: {weak}", "NEEDS_CONTEXT")
    sure = {qid: c for qid, c in choice.items() if qid not in weak}
    if "other" in (sure.get("task_type"), sure.get("work_mode")):
        fire("CLS-5", "task_type or work_mode is other", "NOT_APPLICABLE")
    incident = trusted_flags.get("active_incident_related_to_task") is True
    if choice["work_mode"] == "emergency" and not incident:
        fire("CLS-6", "emergency without a trusted active incident; read-only triage only", "NEEDS_CONTEXT")
    if (noul["needs_context"] > t["context_clear_max"] or trusted_flags.get("needs_context") is True
            or out["provisional_risk"]):
        fire("CLS-7", f"needs_context={noul['needs_context']}, trusted={trusted_flags.get('needs_context')}, "
                      f"risk band={out['provisional_risk']}", "NEEDS_CONTEXT")
    if choice["task_type"] == "analysis" and choice["work_mode"] == "delivery":
        fire("CLS-7b", "analysis in delivery mode: is a production change requested?", "NEEDS_CONTEXT")
    if sure.get("task_type") == "mixed":
        fire("CLS-8", "children inherit this risk floor", "NEEDS_DECOMPOSITION")
    if choice["testing_mode"] == "needs_context":
        fire("CLS-9", "testing_mode is needs_context", "NEEDS_CONTEXT")
    if not stops:
        fire("CLS-10", "no earlier status rule fired", "READY_FOR_PREFLIGHT")

    if incident:
        mode = "emergency"
    else:
        mode = choice["work_mode"] if choice["work_mode"] in ("delivery", "exploration") else None
    out.update(status=stops[0], risk=risk, task_type=choice["task_type"], mode=mode,
               decision_rule_ids=rules, reasons=reasons)
    if stops[0] == "READY_FOR_PREFLIGHT":
        out["testing_mode"] = choice["testing_mode"]
        out["workflow_id"] = next(
            (wid for wid, w in policy["workflows"].items()
             if all({"mode": mode, "risk": risk}[k] == v for k, v in w["select_when"].items())), None)
    return out


def _api_key(models):
    return os.environ.get(models["router"]["api_key_env"], "").strip()


def _contains_key(value, key):
    # compare the escaped forms, so a quote or backslash in the key cannot hide it
    return bool(key) and json.dumps(key, ensure_ascii=False)[1:-1] in json.dumps(value, ensure_ascii=False)


def call_router(payload, models, timeout=60):
    router, key = models["router"], _api_key(models)
    # http.client quotes a malformed header value, key included, in its exception
    if not key or not (key.isascii() and key.isprintable()):
        raise RuntimeError(f"{router['api_key_env']} is unset or malformed")
    req = urllib.request.Request(
        router["base_url"] + router["endpoint"], data=json.dumps(payload).encode("utf-8"), method=router["method"],
        headers={"Content-Type": "application/json", "User-Agent": "routing-client/1.0"})
    req.add_unredirected_header("Authorization", "Bearer " + key)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            body = json.load(resp)
    # external text (error body, exception message, path) is never printed: it can carry the key in escaped form
    except urllib.error.HTTPError as e:
        raise RuntimeError(f"router HTTP {e.code}") from None
    except (OSError, ValueError, http.client.HTTPException) as e:
        raise RuntimeError(f"router call failed ({type(e).__name__})") from None
    if not isinstance(body, dict):
        raise RuntimeError("router response is not a JSON object")
    if _contains_key(body, key):
        raise RuntimeError("router response contains the API key; rejected (SAFE-3)")
    return body


def _read_json(path, arg):
    try:
        text = sys.stdin.read() if path == "-" else Path(path).read_text(encoding="utf-8")
    except OSError as e:
        raise ValueError(f"cannot read {arg}: {e.strerror or type(e).__name__}") from None
    return json.loads(text)  # JSONDecodeError's message has the position, not the document


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--state", help="state JSON file, or - for stdin (optional with --dry-run)")
    ap.add_argument("--trusted-flags", help="JSON file; default state.context.verified_flags")
    ap.add_argument("--inherited-risk-floor", choices=("minor", "standard", "high"))
    ap.add_argument("--dry-run", action="store_true", help="validate and show the payload; no network")
    ap.add_argument("--output", help="also write the result JSON here")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    if not a.state and not a.dry_run:
        ap.error("--state is required unless --dry-run")

    policy, models = load_routing_config(Path(__file__).resolve().parent)
    key = _api_key(models)

    def fail(code, error):
        message = str(error)
        if key:  # second line of defence: escaped forms first, then the raw key
            for form in (json.dumps(key, ensure_ascii=False)[1:-1], repr(key)[1:-1], key):
                message = message.replace(form, "***")
        print(f"ERROR: {message}", file=sys.stderr)
        return code

    try:
        state = _read_json(a.state, "--state") if a.state else {"task": "dry-run smoke check", "context": {}}
        if not isinstance(state, dict) or not isinstance(state.get("task"), str) or not state["task"].strip():
            raise ValueError('state must be an object with a non-empty "task"')
        if a.trusted_flags:
            flags = _read_json(a.trusted_flags, "--trusted-flags")
        else:
            context = state.get("context")
            flags = context.get("verified_flags") if isinstance(context, dict) else None
            flags = {} if flags is None else flags
        # first: the checks below quote flag names in their errors
        if _contains_key([state, flags], key):
            raise ValueError("state or flags contain the router API key (SAFE-3)")
        _check_trusted(flags, a.inherited_risk_floor, policy)
        payload, digest = build_payload(state, policy, models)
    except (OSError, ValueError) as e:
        return fail(2, e)

    result = {"state_digest": digest, "policy_version": policy["version"],
              "router_requested_model": payload["model"], "trusted_flags": flags,
              "inherited_risk_floor": a.inherited_risk_floor}
    if a.dry_run:
        result.update(dry_run=True, payload=payload)
    else:
        try:
            response = call_router(payload, models)
        except RuntimeError as e:
            return fail(1, e)
        result.update(router_actual_model=response.get("model"), usage=response.get("usage"),
                      jev_answers=response.get("answers"))
        result.update(evaluate_decision(response.get("answers"), flags, policy, a.inherited_risk_floor))

    text = json.dumps(result, ensure_ascii=False, indent=2)
    if a.json:
        print(text)
    elif a.dry_run:
        print(f"dry run: {len(payload['questions'])} questions for {payload['model']}\nstate_digest: {digest}")
    else:
        for k in ("state_digest", "router_actual_model", "status", "risk", "provisional_risk", "task_type",
                  "mode", "testing_mode", "workflow_id", "decision_rule_ids"):
            print(f"{k:20} {result[k]}")
        for reason in result["reasons"]:
            print(f"  - {reason}")
        if result["status"] == "READY_FOR_PREFLIGHT":
            print("  ! VER-3 testing-mode guards not evaluated: check the evidence packet")
    if a.output:
        try:
            Path(a.output).write_text(text + "\n", encoding="utf-8")
        except OSError as e:
            # the call is already spent: keep the result on stdout
            if not a.json:
                print(text)
            return fail(1, f"cannot write --output: {e.strerror or type(e).__name__}")
    return 1 if result.get("status") == "BLOCKED" else 0


if __name__ == "__main__":
    sys.exit(main())
