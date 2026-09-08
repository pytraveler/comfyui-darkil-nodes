"""Shared image metadata helpers for darkilNodes image loaders."""

import io
import logging
from math import gcd
from typing import Any, Dict, Optional, Tuple

import numpy as np
import torch
from PIL import Image, ImageOps, ImageSequence


log = logging.getLogger(__name__)


COMMON_RATIOS = (
    (1, 1),
    (5, 4), (4, 5),
    (4, 3), (3, 4),
    (3, 2), (2, 3),
    (16, 10), (10, 16),
    (16, 9), (9, 16),
    (2, 1), (1, 2),
    (37, 20), (20, 37),      
    (64, 27), (27, 64),      
    (21, 9), (9, 21),
    (12, 5), (5, 12),        
)

RATIO_TOLERANCE = 0.01

MAX_PLAIN_RATIO_TERM = 32


def aspect_ratio_value(width: int, height: int) -> float:
    """Aspect ratio as a plain number, width divided by height."""
    if not width or not height:
        return 0.0
    return round(float(width) / float(height), 6)


def aspect_ratio_text(width: int, height: int) -> str:
    """Human readable aspect ratio, for example 16:9 or 1.85:1."""
    if not width or not height:
        return ""

    divisor = gcd(int(width), int(height))
    rw, rh = int(width) // divisor, int(height) // divisor

    if max(rw, rh) <= MAX_PLAIN_RATIO_TERM:
        return f"{rw}:{rh}"

    value = float(width) / float(height)
    best = None
    best_error = RATIO_TOLERANCE
    for cw, ch in COMMON_RATIOS:
        error = abs(value - cw / ch) / (cw / ch)
        if error < best_error:
            best_error = error
            best = (cw, ch)
    if best is not None:
        return f"{best[0]}:{best[1]}"

    if value >= 1.0:
        return f"{value:.2f}:1"
    return f"1:{1.0 / value:.2f}"


def _frame_count(img: Image.Image) -> int:
    try:
        return int(getattr(img, "n_frames", 1) or 1)
    except Exception:
        return 1


def describe_pil(img: Image.Image, file_size: Optional[int] = None) -> Dict[str, Any]:
    """Collect the short metadata block both image loaders show and output."""
    width, height = img.size
    info: Dict[str, Any] = {
        "width": int(width),
        "height": int(height),
        "aspect_ratio": aspect_ratio_value(width, height),
        "aspect_ratio_text": aspect_ratio_text(width, height),
        "format": (img.format or "").upper(),
        "mode": img.mode or "",
        "frames": _frame_count(img),
        "has_alpha": "A" in (img.getbands() or ()),
    }
    if file_size is not None:
        info["file_size"] = int(file_size)
    return info


def describe_bytes(data: bytes) -> Dict[str, Any]:
    """Same as describe_pil, but for an in-memory encoded image."""
    with Image.open(io.BytesIO(data)) as img:
        return describe_pil(img, file_size=len(data))


def format_info_line(info: Dict[str, Any]) -> str:
    """One line summary drawn on the node and returned as the info output."""
    if not info or not info.get("width"):
        return ""

    parts = [
        f"{info.get('width')}x{info.get('height')}",
        info.get("aspect_ratio_text") or "",
        info.get("format") or "",
        info.get("mode") or "",
    ]
    frames = info.get("frames") or 1
    if frames > 1:
        parts.append(f"{frames} frames")

    size = info.get("file_size")
    if size:
        parts.append(human_size(size))

    return " | ".join(p for p in parts if p)


def human_size(num_bytes: int) -> str:
    value = float(num_bytes)
    for unit in ("B", "KB", "MB", "GB"):
        if value < 1024.0 or unit == "GB":
            if unit == "B":
                return f"{int(value)} {unit}"
            return f"{value:.1f} {unit}"
        value /= 1024.0
    return f"{value:.1f} GB"


def pil_to_tensors(img: Image.Image) -> Tuple[torch.Tensor, torch.Tensor]:
    """Convert a PIL image to the (IMAGE, MASK) pair the stock LoadImage returns.

    Mirrors the reference implementation: EXIF orientation is applied, every
    frame of the same size is stacked, and the alpha channel becomes an
    inverted mask.
    """
    output_images = []
    output_masks = []
    base_w, base_h = None, None

    for frame in ImageSequence.Iterator(img):
        frame = ImageOps.exif_transpose(frame)
        rgb = frame.convert("RGB")

        if base_w is None:
            base_w, base_h = rgb.size
        elif rgb.size != (base_w, base_h):
            continue

        array = np.array(rgb).astype(np.float32) / 255.0
        output_images.append(torch.from_numpy(array)[None, ])

        if "A" in frame.getbands():
            alpha = np.array(frame.getchannel("A")).astype(np.float32) / 255.0
            mask = 1.0 - torch.from_numpy(alpha)
        else:
            mask = torch.zeros((64, 64), dtype=torch.float32)
        output_masks.append(mask.unsqueeze(0))

    if not output_images:
        raise ValueError("The image contains no readable frames")

    return torch.cat(output_images, dim=0), torch.cat(output_masks, dim=0)


def empty_image() -> Tuple[torch.Tensor, torch.Tensor]:
    """Neutral 64x64 result used when nothing could be loaded."""
    return (
        torch.zeros((1, 64, 64, 3), dtype=torch.float32),
        torch.zeros((1, 64, 64), dtype=torch.float32),
    )
