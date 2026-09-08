"""Save Image (no metadata) - the stock save node with nothing written into the
file but the picture.

The workflow gets into a saved image through two hidden inputs, `PROMPT` and
`EXTRA_PNGINFO`, which the engine fills from the request for any node that asks
for them. This node does not ask, so there is nothing for it to write even by
accident. The encoded bytes then go through the same stripper the Erase Metadata
node uses, which catches anything the encoder decided to add on its own.
"""

import io
import logging
import os
from typing import Any, Dict, Tuple

import numpy as np
from PIL import Image

import folder_paths  # comfy imports

from ..files import media_metadata


log = logging.getLogger(__name__)


PNG_COMPRESS_LEVEL = 4


def encode(img: Image.Image, image_format: str, quality: int) -> Tuple[bytes, str]:
    """Encode one picture and return the bytes with the extension to use."""
    buffer = io.BytesIO()

    if image_format == "jpeg":
        if img.mode != "RGB":
            img = img.convert("RGB")
        img.save(buffer, format="JPEG", quality=quality,
                 subsampling=0 if quality >= 95 else 2)
        return buffer.getvalue(), "jpg"

    if image_format == "webp":
        img.save(buffer, format="WEBP", quality=quality,
                 lossless=quality >= 100, method=4)
        return buffer.getvalue(), "webp"

    img.save(buffer, format="PNG", compress_level=PNG_COMPRESS_LEVEL)
    return buffer.getvalue(), "png"


class SaveImageNoMeta:

    DEFAULT_NODE_NAME = "SaveImageNoMeta"

    def __init__(self):
        self.output_dir = folder_paths.get_output_directory()
        self.type = "output"

    @classmethod
    def INPUT_TYPES(cls) -> Dict[str, Any]:
        return {
            "required": {
                "images": ("IMAGE", {"tooltip": "The images to save."}),
                "filename_prefix": ("STRING", {
                    "default": "ComfyUI",
                    "tooltip": "The prefix for the file to save. Takes the same "
                               "formatting as the stock node, for example "
                               "%date:yyyy-MM-dd% or a subfolder/name.",
                }),
                "format": (["png", "jpeg", "webp"], {
                    "default": "png",
                    "tooltip": "PNG and WEBP keep an alpha channel; JPEG drops it.",
                }),
                "quality": ("INT", {
                    "default": 92, "min": 1, "max": 100, "step": 1,
                    "tooltip": "JPEG and WEBP only, ignored for PNG. "
                               "100 makes WEBP lossless.",
                }),
            },
        }

    RETURN_TYPES = ("IMAGE",)
    RETURN_NAMES = ("images",)
    FUNCTION = "save_images"
    OUTPUT_NODE = True
    CATEGORY = "darkilNodes/images"

    DESCRIPTION = (
        "Saves images to the output folder with no metadata in them: no prompt, "
        "no workflow, no EXIF, nothing but the picture.\n\n"
        "The stock save node asks the engine for the hidden PROMPT and "
        "EXTRA_PNGINFO inputs and writes them into the file. This one never asks "
        "for them, so there is nothing to write even by accident, and the encoded "
        "bytes are passed through the same stripper the Erase Metadata node uses "
        "before they reach the disk.\n\n"
        "Everything else works like the stock node: the same filename_prefix "
        "formatting, the same counter, the same subfolders, and the images come "
        "out of the node again so it can sit in the middle of a chain."
    )

    def save_images(self, images, filename_prefix: str = "ComfyUI",
                    format: str = "png", quality: int = 92) -> Dict[str, Any]:
        full_output_folder, filename, counter, subfolder, filename_prefix = \
            folder_paths.get_save_image_path(
                filename_prefix, self.output_dir, images[0].shape[1], images[0].shape[0]
            )

        results = []
        leftovers = set()

        for batch_number, image in enumerate(images):
            array = 255.0 * image.cpu().numpy()
            img = Image.fromarray(np.clip(array, 0, 255).astype(np.uint8))

            data, extension = encode(img, format, quality)

            stripped = media_metadata.strip_bytes(data)
            if stripped is not None:
                data, removed = stripped
                leftovers.update(removed)

            name = filename.replace("%batch_num%", str(batch_number))
            file = f"{name}_{counter:05}_.{extension}"
            with open(os.path.join(full_output_folder, file), "wb") as handle:
                handle.write(data)

            results.append({
                "filename": file,
                "subfolder": subfolder,
                "type": self.type,
            })
            counter += 1

        if leftovers:
            log.info("[darkilNodes.SaveImageNoMeta] Encoder additions removed: %s",
                     ", ".join(sorted(leftovers)))

        return {"ui": {"images": results}, "result": (images,)}
