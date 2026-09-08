"""Erase Metadata - takes the workflow, and every other tag, out of media.

One input, one output, the same value on both sides. What the node does in
between depends on what arrived; anything it does not recognise goes straight
through untouched.
"""

import logging
import os
from pathlib import Path
from typing import Any, List, Tuple

import folder_paths  # comfy imports

from comfy.comfy_types.node_typing import IO

from . import media_metadata


log = logging.getLogger(__name__)


MAX_DEPTH = 4


def _is_video(value) -> bool:
    try:
        from comfy_api.input import VideoInput
    except Exception:
        return False
    try:
        return isinstance(value, VideoInput)
    except Exception:
        return False


def _comfy_roots() -> List[Path]:
    roots = []
    for getter in (folder_paths.get_output_directory,
                   folder_paths.get_temp_directory,
                   folder_paths.get_input_directory):
        try:
            roots.append(Path(getter()).resolve())
        except Exception:
            pass
    return roots


def _as_media_path(text: str):
    """A string is a file to clean only if it really is one.

    An absolute path is taken at its word. A relative one is looked for in the
    folders ComfyUI writes to, so a bare `ComfyUI_00001_.png` from an upstream
    node resolves, while an ordinary piece of text does not accidentally name
    something.
    """
    text = (text or "").strip().strip('"')
    if not text or len(text) > 4096:
        return None
    try:
        candidate = Path(text)
    except Exception:
        return None
    if not media_metadata.looks_like_media(candidate):
        return None

    if candidate.is_absolute():
        return candidate if candidate.is_file() else None

    for root in _comfy_roots():
        try:
            resolved = (root / candidate).resolve()
        except Exception:
            continue
        if not resolved.is_file():
            continue
        try:
            resolved.relative_to(root)
        except ValueError:
            continue
        return resolved
    return None


class EraseMetadata:

    DEFAULT_NODE_NAME = "EraseMetadata"

    @classmethod
    def INPUT_TYPES(cls):
        return {
            "required": {
                "value": (IO.ANY,),
            },
            "hidden": {
                "COMFY_LOCALE_SETTING": ("STRING", {})
            },
        }

    RETURN_TYPES = (IO.ANY,)
    RETURN_NAMES = ("value",)
    FUNCTION = "erase"
    CATEGORY = "darkilNodes/files"

    DESCRIPTION = (
        "Strips metadata out of what passes through it. One input, one output, "
        "and anything it does not recognise comes out as it went in.\n\n"
        "It works on VIDEO and on file names: any string naming a media file, or "
        "a list of them, is cleaned in place. PNG, JPEG, WEBP and GIF are taken "
        "apart chunk by chunk with the pixels copied through; MP4, MOV, MKV, "
        "WEBM, AVI, MP3, FLAC, WAV, OGG and OPUS are rewritten by stream copy.\n\n"
        "It cannot do anything for an IMAGE, MASK, AUDIO or LATENT input, and "
        "will say so in the log. Those are plain tensors with nowhere to keep a "
        "workflow: ComfyUI adds it at save time, from hidden inputs the save "
        "node gets straight from the request, so no node upstream can stop it. "
        "To stop that, start ComfyUI with --disable-metadata, or save through "
        "Save Image (no metadata) from this pack."
    )

    @classmethod
    def VALIDATE_INPUTS(cls, *args, **kwargs) -> bool:
        return True

    def _video(self, value, report: List[str]):
        temp_dir = Path(folder_paths.get_temp_directory())
        stem = "video"
        try:
            source = value.get_stream_source()
            if isinstance(source, (str, os.PathLike)):
                stem = Path(os.fspath(source)).stem[:64] or "video"
        except Exception:
            pass

        cleaned, removed = media_metadata.strip_video(value, temp_dir, stem)
        if removed:
            report.append(f"VIDEO: {', '.join(removed)}")
        else:
            report.append("VIDEO: nothing to remove")
        return cleaned

    def _text(self, value, report: List[str]):
        path = _as_media_path(value)
        if path is None:
            return value
        removed = media_metadata.strip_file(path)
        if removed:
            report.append(f"{path.name}: {', '.join(removed)}")
        else:
            report.append(f"{path.name}: nothing to remove")
        return value

    def _blob(self, value, report: List[str]):
        result = media_metadata.strip_bytes(bytes(value))
        if result is None:
            return value
        cleaned, removed = result
        if removed:
            report.append(f"bytes: {', '.join(removed)}")
        else:
            report.append("bytes: nothing to remove")
        return cleaned

    def _walk(self, value, report: List[str], depth: int = 0):
        if value is None:
            return value

        if isinstance(value, str):
            return self._text(value, report)

        if isinstance(value, (bytes, bytearray, memoryview)):
            return self._blob(value, report)

        if _is_video(value):
            return self._video(value, report)

        if isinstance(value, (list, tuple)) and depth < MAX_DEPTH:
            cleaned = [self._walk(item, report, depth + 1) for item in value]
            if isinstance(value, tuple):
                return tuple(cleaned)
            return cleaned

        return value

    def erase(self, value: Any = None, **kwargs) -> Tuple[Any]:
        report: List[str] = []
        try:
            cleaned = self._walk(value, report)
        except Exception as e:
            # A passthrough node that breaks the run would be worse than one
            # that quietly passes the value on.
            log.error("[darkilNodes.EraseMetadata] Failed, passing the value through: %s", e)
            return (value,)

        if report:
            for line in report:
                log.info("[darkilNodes.EraseMetadata] %s", line)
        else:
            log.info(
                "[darkilNodes.EraseMetadata] Nothing to do for %s: it holds no metadata. "
                "The workflow is written by the save node, not carried on the link.",
                type(value).__name__,
            )

        return (cleaned,)
