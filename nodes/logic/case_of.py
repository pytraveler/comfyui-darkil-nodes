import json
import math
import re
from decimal import Decimal, InvalidOperation

from comfy.comfy_types.node_typing import IO

from ..text.utilities import parse_other_vals


_VARIABLE_INPUT = re.compile(r"variable_([1-9][0-9]*)")
_PLACEHOLDER = re.compile(r"\{\{([^{}]+)\}\}")
_OUTPUT_TYPES = ("STRING", "INT", "FLOAT", "COMBO", "BOOLEAN")
_TRUE_VALUES = {"true", "1", "yes", "on"}
_FALSE_VALUES = {"false", "0", "no", "off", ""}


class _VariableInputs(dict):
    def __contains__(self, name):
        return isinstance(name, str) and _VARIABLE_INPUT.fullmatch(name) is not None

    def __missing__(self, name):
        if name in self:
            return self["variable_1"]
        raise KeyError(name)


def _read_rules(raw):
    try:
        rows = json.loads(raw)
    except (TypeError, ValueError) as error:
        raise ValueError("Expected a JSON array of case rules.") from error
    if not isinstance(rows, list):
        raise ValueError("Expected a JSON array of case rules.")

    rules = []
    for index, row in enumerate(rows, 1):
        if not isinstance(row, dict):
            raise ValueError(f"Rule {index} must be an object.")
        mode = row.get("mode")
        pattern = row.get("pattern")
        result = row.get("result")
        if mode not in ("exact", "contains", "regex") or not isinstance(pattern, str) or not isinstance(result, str):
            raise ValueError(f"Rule {index} must have a matching mode, a text pattern and a text result.")
        if mode == "regex":
            try:
                pattern = re.compile(pattern)
            except (re.error, OverflowError, RecursionError) as error:
                raise ValueError(f"Rule {index} has an invalid regular expression. {error}") from error
        rules.append((mode, pattern, result))
    return rules


def _select_result(case, rules, default_value):
    for index, (mode, pattern, result) in enumerate(rules, 1):
        if mode == "exact" and case == pattern:
            return result, f"rule {index}"
        if mode == "contains" and pattern in case:
            return result, f"rule {index}"
        if mode == "regex" and pattern.search(case):
            return result, f"rule {index}"
    return default_value, "default_value"


def _convert_result(text, output_type):
    if output_type == "INT":
        return math.floor(Decimal(text.strip()))
    if output_type == "FLOAT":
        return float(text)
    if output_type == "BOOLEAN":
        token = text.strip().lower()
        if token in _TRUE_VALUES:
            return True
        if token in _FALSE_VALUES:
            return False
        raise ValueError("Use true/false, yes/no, on/off or 1/0.")
    return text


class CaseOf:
    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "case_of": ("STRING,INT,FLOAT,BOOLEAN,BOOL,COMBO", {"forceInput": True}),
                "default_value": ("STRING", {"default": "", "multiline": True, "dynamicPrompts": False}),
            },
            "optional": _VariableInputs(variable_1=("STRING", {"forceInput": True})),
            "hidden": {
                "output_type": ("STRING", {"default": "STRING"}),
                "rules": ("STRING", {"default": "[]"}),
            },
        }

    # Receive each variable input as a whole list while preserving per-case output mapping.
    INPUT_IS_LIST = True
    OUTPUT_IS_LIST = (True,)
    RETURN_TYPES = (IO.ANY,)
    RETURN_NAMES = ("value",)
    FUNCTION = "select_case"
    CATEGORY = "darkilNodes/logic"
    DESCRIPTION = (
        "Returns the first matching rule or default_value. Rules support exact matches, "
        "substrings and Python regular expressions. Connect name = value lines to variable_N "
        "inputs to substitute {{name}} in results."
    )

    @classmethod
    def VALIDATE_INPUTS(cls, rules=None):
        try:
            if rules:
                _read_rules(rules[0])
        except ValueError as error:
            return str(error)
        return True

    def select_case(self, case_of, default_value, output_type=None, rules=None, **inputs):
        compiled = _read_rules(rules[0] if rules else "[]")
        kind = output_type[0] if output_type else "STRING"
        if kind not in _OUTPUT_TYPES:
            raise ValueError(f"Unknown Case Of output type {kind!r}.")
        variable_inputs = []
        for name, sources in inputs.items():
            match = _VARIABLE_INPUT.fullmatch(name)
            if match:
                variable_inputs.append((int(match[1]), sources))
        variable_inputs.sort(key=lambda slot: slot[0])
        variables, _ = parse_other_vals([
            source for _, sources in variable_inputs for source in sources if source is not None
        ])

        def substitute(match):
            return variables.get(match[1].strip(), "")

        results = []
        for index, value in enumerate(case_of):
            if isinstance(value, bool):
                case = str(value).lower()
            elif isinstance(value, (str, int, float)):
                case = str(value)
            else:
                raise ValueError("case_of expects a string, integer, float or boolean.")
            fallback = default_value[min(index, len(default_value) - 1)] if default_value else ""
            template, source = _select_result(case, compiled, fallback)
            text = _PLACEHOLDER.sub(substitute, template)
            try:
                results.append(_convert_result(text, kind))
            except (InvalidOperation, OverflowError, TypeError, ValueError) as error:
                raise ValueError(f"Case Of could not convert {source} ({text!r}) to {kind}. {error}") from error
        return (results,)
