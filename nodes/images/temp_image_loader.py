"""Load Image (Temp) - a Load Image whose uploads never reach the input folder."""

import logging
from typing import Any, Dict, Tuple

from PIL import Image

from ..global_utils import (
    load_localized_help_text as localize_help_text,
    class_name_to_node_name as def_node_name,
)
from . import temp_store
from .image_info import describe_pil, format_info_line, pil_to_tensors


log = logging.getLogger(__name__)


class TempImageLoader:
    @classmethod
    def INPUT_TYPES(cls) -> Dict[str, Any]:
        values = temp_store.list_all_values()
        return {
            "required": {
                "image": (values or [""], {}),
            },
            "hidden": {
                "COMFY_LOCALE_SETTING": ("STRING", {})
            }
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT", "INT", "FLOAT", "STRING", "STRING", "STRING", "STRING",)
    RETURN_NAMES = ("image", "mask", "width", "height", "aspect_ratio", "aspect_ratio_text", "format", "info", "help",)
    FUNCTION = "process"
    CATEGORY = "darkilNodes/images"

    HELP_TEXT = """Loads an image that was uploaded straight into the ComfyUI temporary folder.

Unlike the stock Load Image node, nothing is written to `ComfyUI/input`. Files go to
`ComfyUI/temp/darkil_temp_images/<bucket>/`, and ComfyUI erases its whole temp folder
both when the server starts and when it stops. So the uploads live exactly as long as
the running session does, and a saved workflow never drags the pictures along with it.

Each node instance owns its own bucket, created the first time you upload into it.
A copy of the node keeps the same bucket, so the original and the copy share one set
of images - clearing one of them clears both.

Widgets and buttons:
- **image** (COMBO): the selected file, written the way ComfyUI writes image
  widget values - `darkil_temp_images/<bucket>/<name> [temp]`. The `[temp]` on the
  end is what tells the rest of ComfyUI which folder to look in; without it the
  mask editor and anything else that re-derives the file from this string would
  go looking in `input`.
- **upload**: add one or more images to this node's bucket.
- **arrows / counter**: step through the images of this bucket.
- **remove**: delete the selected image from the bucket.
- **clear**: delete every image of this bucket.

Images can also be dropped onto the node, or pasted into it with ctrl+v or the
`Paste Image` entry in the node menu. A pasted picture arrives from the browser
named `image.png`, so it is renamed to `pasted_<date>_<time>.png` on the way in.

Outputs:
1. **image** - the decoded image, same conventions as the stock loader (EXIF rotation
   applied, animated files stacked into a batch).
2. **mask** - inverted alpha channel, or zeros when the image has none.
3. **width**, **height** - pixel size.
4. **aspect_ratio** - width divided by height, as a number.
5. **aspect_ratio_text** - the readable form, for example `16:9` or `1.85:1`.
6. **format** - PNG, JPEG, WEBP and so on.
7. **info** - the one line summary shown on the node.
8. **help** - this text.

After a server restart the temporary files are gone: the node reports the missing file
and you upload it again.

The mask editor works on this node. It saves what you paint into `ComfyUI/input`,
which is its own behaviour and not something the node controls, and points the node
at that copy - so the one image you masked does outlive the session. The node says
`edited copy, from the input folder` while that is what it is pointing at."""

    @classmethod
    def VALIDATE_INPUTS(cls, image):
        try:
            path = temp_store.resolve_value(image)
        except temp_store.TempStoreError as e:
            return str(e)
        if not path.is_file():
            return (
                f"Temporary image '{image}' no longer exists. "
                "The temp folder is cleared when ComfyUI restarts - upload it again."
            )
        return True

    @classmethod
    def IS_CHANGED(cls, image, **kwargs):
        try:
            return temp_store.signature(temp_store.resolve_value(image))
        except temp_store.TempStoreError:
            return "invalid"

    def process(self, image: str, **kwargs) -> Tuple[Any, ...]:
        help_text = localize_help_text(
            def_node_name(TempImageLoader),
            default=TempImageLoader.HELP_TEXT,
            locale_str=kwargs.get("COMFY_LOCALE_SETTING", "en"),
        )

        path = temp_store.resolve_value(image)
        if not path.is_file():
            raise FileNotFoundError(
                f"[darkilNodes.TempImageLoader] Temporary image '{image}' is gone. "
                "ComfyUI clears its temp folder on restart - upload the image again."
            )

        with Image.open(path) as img:
            info = describe_pil(img, file_size=path.stat().st_size)
            tensor, mask = pil_to_tensors(img)

        info_line = format_info_line(info)

        return (
            tensor,
            mask,
            info["width"],
            info["height"],
            info["aspect_ratio"],
            info["aspect_ratio_text"],
            info["format"],
            info_line,
            help_text,
        )
