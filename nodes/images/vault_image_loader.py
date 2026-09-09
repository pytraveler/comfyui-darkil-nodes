"""Load Image (Vault) - reads images out of a password protected container."""

import io
import logging
from typing import Any, Dict, Tuple

from PIL import Image

from ..global_utils import (
    load_localized_help_text as localize_help_text,
    class_name_to_node_name as def_node_name,
)
from . import vault_store
from .image_info import format_info_line, pil_to_tensors


log = logging.getLogger(__name__)


class VaultImageLoader:
    @classmethod
    def INPUT_TYPES(cls) -> Dict[str, Any]:
        return {
            "required": {
                "vault_file": ("STRING", {"default": "images.dkvault"}),
                "entry_id": ("STRING", {"default": ""}),
            },
            "hidden": {
                "COMFY_LOCALE_SETTING": ("STRING", {})
            }
        }

    RETURN_TYPES = ("IMAGE", "MASK", "INT", "INT", "FLOAT", "STRING", "STRING", "STRING", "STRING",)
    RETURN_NAMES = ("image", "mask", "width", "height", "aspect_ratio", "aspect_ratio_text", "format", "info", "help",)
    FUNCTION = "process"
    CATEGORY = "darkilNodes/images"

    HELP_TEXT = """Loads an image out of an encrypted container kept in `ComfyUI/input`.

The container is one file holding many images. Nothing about them is readable
without the password: not the pixels, not the file names, not even how the images
are catalogued. It uses AES-256-CTR with an HMAC-SHA256 tag on every block, and the
key comes from the password through PBKDF2-HMAC-SHA256.

The password is typed in the browser and turned into a key that lives only in the
running ComfyUI process. It is never written to the workflow, to a file, or to the
log. Restarting ComfyUI forgets it and the node asks again; the lock button forgets
it straight away.

Widgets and buttons:
- **vault_file** (STRING): name of the container inside `ComfyUI/input`.
- **entry_id** (STRING): which image is selected. The node UI sets it, the name is
  shown on the node instead of the raw id.
- **unlock / lock**: enter the password, or forget it now.
- **new vault**: create an empty container under the name in `vault_file`.
- **arrows / counter**: step through the images in the container.
- **add**: put one or more images into the container.
- **remove**: delete the selected image from the container.

Images can also be dropped straight onto the node, or pasted into it with ctrl+v
or the `Paste Image` entry in the node menu. Pasting into a locked vault asks for
the password first rather than refusing. A pasted picture arrives from the browser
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

The mask editor works on this node, and the round trip stays inside the vault. Two
things follow from ComfyUI's own design, and both are handled rather than hidden:

- The editor reads whatever URL the node is showing. That URL is this pack's own,
  and it decrypts the entry on the way out: the pixels exist in memory and in the
  browser, and at no point as a file anywhere on disk. Locking, or picking another
  entry, and the picture is gone from the screen with it.
- The editor saves what you painted as a plain PNG in `ComfyUI/input`. That part is
  ComfyUI's own doing and cannot be turned off, so the node takes it straight back:
  the moment the pointer to that file appears, the file is read, stored as a new
  encrypted entry named `<original>_masked.png`, and the four scratch files the
  editor left are deleted. The original entry is untouched, so nothing is lost if
  the edit was a mistake.

A note on where the password travels: it goes from the browser to ComfyUI over the
same connection everything else uses. On a local ComfyUI that is fine. A ComfyUI
published on a network without TLS sends it in the clear, like every other request."""

    @classmethod
    def VALIDATE_INPUTS(cls, vault_file, entry_id):
        try:
            path = vault_store.resolve_vault(vault_file)
        except vault_store.VaultStoreError as e:
            return str(e)
        if not path.is_file():
            return f"Vault '{vault_file}' was not found in the input folder"
        selected = str(entry_id or "").strip()
        if not selected:
            return "No image selected in the vault"

        # The key is here at validation time, so check the entry too rather
        # than letting a stale selection fail halfway through a run.
        try:
            ids = {e["id"] for e in vault_store.list_entries(vault_file)}
        except vault_store.VaultStoreError as e:
            return str(e)
        except Exception as e:
            return f"Could not read the vault: {e}"

        if selected not in ids:
            return (
                f"The selected image is no longer in '{vault_file}'. "
                "Pick another one on the node."
            )
        return True

    @classmethod
    def IS_CHANGED(cls, vault_file, entry_id, **kwargs):
        try:
            path = vault_store.resolve_vault(vault_file)
        except vault_store.VaultStoreError:
            return "invalid"
        if not path.is_file() or not vault_store.is_unlocked(vault_file):
            return "locked"
        return f"{path.name}:{entry_id}"

    def process(self, vault_file: str, entry_id: str, **kwargs) -> Tuple[Any, ...]:
        help_text = localize_help_text(
            def_node_name(VaultImageLoader),
            default=VaultImageLoader.HELP_TEXT,
            locale_str=kwargs.get("COMFY_LOCALE_SETTING", "en"),
        )

        data, entry = vault_store.read_image(vault_file, entry_id)

        with Image.open(io.BytesIO(data)) as img:
            tensor, mask = pil_to_tensors(img)

        info_line = entry.get("info_line") or format_info_line(entry)

        return (
            tensor,
            mask,
            entry.get("width", 0),
            entry.get("height", 0),
            entry.get("aspect_ratio", 0.0),
            entry.get("aspect_ratio_text", ""),
            entry.get("format", ""),
            info_line,
            help_text,
        )
