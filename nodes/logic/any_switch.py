import json
import logging
from typing import Any, Dict, Tuple

from comfy.comfy_types.node_typing import IO
from comfy_execution.graph import is_link


log = logging.getLogger(__name__)


class _DynamicInputs(dict):
    def __contains__(self, name):
        return isinstance(name, str) and name.startswith("any_")

    def __missing__(self, name):
        if name in self:
            return self["any_1"]
        raise KeyError(name)


class AnySwitch:

    DEFAULT_NODE_NAME = "AnySwitch"

    @classmethod
    def INPUT_TYPES(cls) -> Dict[str, Any]:
        return {
            "required": {},
            "optional": _DynamicInputs(any_1=(IO.ANY, {"lazy": True})),
            "hidden": {
                "enabled_mask": ("STRING", {"default": "{}"}),
                "COMFY_LOCALE_SETTING": ("STRING", {}),
                "unique_id": "UNIQUE_ID",
                "execution_list": "EXECUTION_LIST",
            },
        }

    RETURN_TYPES = (IO.ANY,)
    RETURN_NAMES = ("value",)
    FUNCTION = "switch"
    CATEGORY = "darkilNodes/logic"
    OUTPUT_NODE = False

    HELP_TEXT = """Any Switch outputs the first input that is both connected and enabled.

Connect any number of inputs (any_1, any_2, ...); a new slot appears once the
last one is filled. Each input has a checkbox in the right column: uncheck it to
skip that input without disconnecting the upstream node.

Enabled inputs are evaluated in order until one produces a value. Disabled
inputs and later alternatives are skipped when the switch is their only
consumer. If none qualifies the node outputs None."""

    @classmethod
    def VALIDATE_INPUTS(cls, *args, **kwargs) -> bool:
        return True

    def _parse_mask(self, enabled_mask: str) -> Dict[str, bool]:
        try:
            mask = json.loads(enabled_mask) if enabled_mask else {}
        except (TypeError, ValueError) as e:
            log.warning(f"[darkilNodes.AnySwitch] enabled_mask parse error: {e}")
            mask = {}
        return mask if isinstance(mask, dict) else {}

    def _enabled_inputs(self, enabled_mask, inputs):
        mask = self._parse_mask(enabled_mask)
        candidates = []
        for name in inputs:
            if not name.startswith("any_"):
                continue
            suffix = name[len("any_"):]
            if not mask.get(suffix, True):
                continue
            try:
                order = int(suffix)
            except ValueError:
                order = 0
            candidates.append((order, name))
        candidates.sort(key=lambda item: item[0])
        return [name for _, name in candidates]

    def check_lazy_status(self, enabled_mask="{}", unique_id=None, execution_list=None, **kwargs):
        names = self._enabled_inputs(enabled_mask, kwargs)
        if execution_list is None:
            return [name for name in names if kwargs[name] is None]

        node_inputs = execution_list.dynprompt.get_node(unique_id)["inputs"]
        for name in names:
            if kwargs[name] is not None:
                break
            link = node_inputs.get(name)
            if is_link(link):
                cached = execution_list.get_cache(link[0], unique_id)
                if cached is None or cached.outputs is None:
                    return [name]
        return []

    def switch(self, enabled_mask: str = "{}", **kwargs) -> Tuple[Any]:
        for name in self._enabled_inputs(enabled_mask, kwargs):
            if kwargs[name] is not None:
                return (kwargs[name],)
        return (None,)
