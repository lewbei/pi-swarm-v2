"""Docker-only candidate runner: receives inputs, never outer expected values."""
import contextlib
import importlib.util
import io
import json
import sys
from pathlib import Path


def encode(value):
    if type(value) is bool:
        return {"type": "bool", "value": value}
    if type(value) is int:
        return {"type": "int", "value": str(value)}
    if type(value) in (list, tuple):
        return {"type": "list" if type(value) is list else "tuple", "items": [encode(x) for x in value]}
    if type(value) is str:
        return {"type": "str", "value": value}
    if value is None:
        return {"type": "none"}
    return {"type": "unsupported", "pythonType": type(value).__name__, "repr": repr(value)[:2000]}


def decode(value):
    kind = value["type"]
    if kind == "int":
        return int(value["value"])
    if kind == "list":
        return [decode(x) for x in value["items"]]
    if kind == "tuple":
        return tuple(decode(x) for x in value["items"])
    raise ValueError("Unsupported input type")


def exception(error):
    return {"type": type(error).__name__, "message": str(error)[:4000]}


def main():
    request = json.loads(sys.stdin.read())
    if set(request) != {"function", "cases"} or any(set(x) != {"caseId", "args"} for x in request["cases"]):
        raise ValueError("Child accepts function and input cases only")
    output, errors = io.StringIO(), io.StringIO()
    load_error = None
    with contextlib.redirect_stdout(output), contextlib.redirect_stderr(errors):
        try:
            spec = importlib.util.spec_from_file_location("pilot_candidate", Path("/workspace/solution.py"))
            module = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(module)
            function = getattr(module, request["function"])
        except BaseException as error:
            load_error = exception(error)
        rows = []
        for entry in request["cases"]:
            args = [decode(x) for x in entry["args"]]
            actual, failed = None, load_error
            if load_error is None:
                try:
                    actual = encode(function(*args))
                except BaseException as error:
                    failed = exception(error)
            rows.append({"caseId": entry["caseId"], "invoked": load_error is None,
                         "actual": actual, "postArgs": [encode(x) for x in args], "exception": failed})
    sys.stdout.write(json.dumps({"schemaVersion": 1, "complete": True, "rows": rows,
                                 "loadException": load_error,
                                 "diagnostics": {"stdout": output.getvalue(), "stderr": errors.getvalue(),
                                                 "trust": "untrusted candidate text"}}, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main()
