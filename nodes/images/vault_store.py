"""Vault files in ComfyUI/input, plus the in-memory key cache.

The password itself is never stored anywhere. It is typed in the browser, sent
once to unlock, turned into a key, and that key lives in this process and
nothing else: not in the workflow JSON, not in a file, not in a log. Restarting
ComfyUI forgets it, and the lock button on the node forgets it sooner.

Sending the password over HTTP is as private as the ComfyUI connection itself.
On the usual localhost setup that is fine; a ComfyUI published on a network
without TLS puts it on the wire in the clear, and the README says so.
"""

import hashlib
import io
import logging
import re
import shutil
import threading
import time
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image

import folder_paths  # comfy import

from . import vault_crypto as vc
from .image_info import describe_bytes, format_info_line


log = logging.getLogger(__name__)


DEFAULT_EXTENSION = ".dkvault"
THUMB_BOX = 512
THUMB_QUALITY = 82
THUMB_BACKGROUND = (32, 32, 32)

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff",
}


class VaultStoreError(Exception):
    """A rejected path, a locked vault, or a missing entry."""


class VaultLocked(VaultStoreError):
    """No key in this session for the vault being asked about."""


def input_dir() -> Path:
    return Path(folder_paths.get_input_directory())


def resolve_vault(name: str) -> Path:
    """Map the widget value to a path, refusing anything outside input/."""
    raw = str(name or "").strip().replace("\\", "/")
    if not raw:
        raise VaultStoreError("No vault file name given")
    if raw.startswith("/") or ".." in raw.split("/"):
        raise VaultStoreError("Vault name must stay inside the input folder")

    root = input_dir().resolve()
    path = (root / raw).resolve()
    try:
        path.relative_to(root)
    except ValueError:
        raise VaultStoreError("Vault name must stay inside the input folder")

    if path.is_dir():
        raise VaultStoreError(f"{raw} is a folder")
    return path


def list_vault_files() -> List[str]:
    """Every file in input/ that really is one of our containers."""
    root = input_dir()
    if not root.is_dir():
        return []

    found: List[str] = []
    for path in sorted(root.rglob("*")):
        if not path.is_file() or path.stat().st_size < vc.HEADER_SIZE:
            continue
        try:
            with path.open("rb") as f:
                if f.read(len(vc.MAGIC)) != vc.MAGIC:
                    continue
        except OSError:
            continue
        found.append(path.relative_to(root).as_posix())
    return found


_keys: Dict[str, bytes] = {}
_lock = threading.Lock()


def _cache_key(path: Path) -> str:
    return str(path.resolve()).lower()


def unlock(name: str, password: str) -> Dict[str, Any]:
    path = resolve_vault(name)
    if not path.is_file():
        raise VaultStoreError(f"{name} does not exist")

    master = vc.unlock(path, password)
    with _lock:
        _keys[_cache_key(path)] = master
    return status(name)


def create(name: str, password: str) -> Dict[str, Any]:
    path = resolve_vault(name)
    if not path.suffix:
        path = path.with_suffix(DEFAULT_EXTENSION)
    if path.exists():
        raise VaultStoreError(f"{path.name} already exists")
    if not str(password or "").strip():
        raise VaultStoreError("The password cannot be empty")

    master = vc.create(path, password)
    with _lock:
        _keys[_cache_key(path)] = master
    return status(path.relative_to(input_dir().resolve()).as_posix())


def lock(name: str) -> bool:
    path = resolve_vault(name)
    with _lock:
        return _keys.pop(_cache_key(path), None) is not None


def lock_all() -> int:
    with _lock:
        count = len(_keys)
        _keys.clear()
    return count


def key_for(name: str) -> bytes:
    path = resolve_vault(name)
    with _lock:
        master = _keys.get(_cache_key(path))
    if master is None:
        raise VaultLocked(f"Vault '{name}' is locked. Enter its password on the node.")
    return master


def is_unlocked(name: str) -> bool:
    try:
        key_for(name)
        return True
    except VaultStoreError:
        return False


def status(name: str) -> Dict[str, Any]:
    """What the node needs to draw its lock bar."""
    result: Dict[str, Any] = {
        "vault": str(name or ""),
        "exists": False,
        "is_vault": False,
        "unlocked": False,
        "count": 0,
        "backend": vc.backend_name(),
        "error": "",
    }

    try:
        path = resolve_vault(name)
    except VaultStoreError as e:
        result["error"] = str(e)
        return result

    result["exists"] = path.is_file()
    if not result["exists"]:
        return result

    try:
        vc.read_header(path)
        result["is_vault"] = True
    except vc.VaultError as e:
        result["error"] = str(e)
        return result

    result["unlocked"] = is_unlocked(name)
    if result["unlocked"]:
        try:
            result["count"] = len(vc.entries(path, key_for(name)))
        except Exception as e:
            result["error"] = str(e)
    return result


def _entry_payload(entry: Dict[str, Any]) -> Dict[str, Any]:
    info = dict(entry.get("info") or {})
    return {
        "id": entry.get("id", ""),
        "name": entry.get("name", ""),
        "added_at": entry.get("added_at", 0.0),
        "width": info.get("width", 0),
        "height": info.get("height", 0),
        "aspect_ratio": info.get("aspect_ratio", 0.0),
        "aspect_ratio_text": info.get("aspect_ratio_text", ""),
        "format": info.get("format", ""),
        "mode": info.get("mode", ""),
        "frames": info.get("frames", 1),
        "file_size": info.get("file_size", 0),
        "info_line": format_info_line(info),
        "has_thumb": bool(entry.get("thumb")),
    }


def list_entries(name: str) -> List[Dict[str, Any]]:
    path = resolve_vault(name)
    entries = vc.entries(path, key_for(name))
    entries.sort(key=lambda e: (e.get("added_at", 0.0), str(e.get("name", "")).lower()))
    return [_entry_payload(e) for e in entries]


def make_thumbnail(data: bytes) -> Optional[bytes]:
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.load()
            if img.mode in ("RGBA", "LA", "P"):
                rgba = img.convert("RGBA")
                flat = Image.new("RGB", rgba.size, THUMB_BACKGROUND)
                flat.paste(rgba, mask=rgba.split()[-1])
                img = flat
            else:
                img = img.convert("RGB")
            img.thumbnail((THUMB_BOX, THUMB_BOX))
            out = io.BytesIO()
            img.save(out, "JPEG", quality=THUMB_QUALITY)
            return out.getvalue()
    except Exception as e:
        log.warning("[darkilNodes.vault] thumbnail failed: %s", e)
        return None


def add_image(name: str, filename: str, data: bytes) -> Dict[str, Any]:
    if not data:
        raise VaultStoreError("Empty upload")

    safe_name = Path(str(filename or "image.png")).name
    if Path(safe_name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise VaultStoreError(f"Unsupported image extension: {safe_name}")

    try:
        info = describe_bytes(data)
    except Exception as e:
        raise VaultStoreError(f"Not a readable image: {e}")

    path = resolve_vault(name)
    entry = vc.add_entry(
        path, key_for(name), safe_name, data, info,
        thumb=make_thumbnail(data), added_at=time.time(),
    )
    return _entry_payload(entry)


def delete_image(name: str, entry_id: str) -> bool:
    path = resolve_vault(name)
    return vc.delete_entry(path, key_for(name), str(entry_id))


def read_thumbnail(name: str, entry_id: str) -> bytes:
    path = resolve_vault(name)
    master = key_for(name)
    entry = vc.find_entry(vc.load_index(path, master), str(entry_id))
    if entry is None:
        raise VaultStoreError(f"No entry {entry_id} in {name}")
    if not entry.get("thumb"):
        thumb = make_thumbnail(vc.read_blob(path, master, entry, "data"))
        if thumb is None:
            raise VaultStoreError("Could not build a preview for this entry")
        return thumb
    return vc.read_blob(path, master, entry, "thumb")


def render_channel(data: bytes, channel: str) -> Tuple[bytes, str]:
    """Serve one entry the way ComfyUI's own /view serves a file.

    The mask editor asks the node's image URL for `channel=rgb` and then
    `channel=a`, and builds its base layer and its mask from the two. Matching
    that here is what lets the editor work straight off an encrypted entry,
    with the decrypted bytes never leaving this process.
    """
    channel = (channel or "rgba").lower()
    if channel not in ("rgb", "a"):
        return data, "image/png"

    with Image.open(io.BytesIO(data)) as img:
        img.load()
        if channel == "rgb":
            if img.mode == "RGBA":
                r, g, b, _ = img.split()
                out_img = Image.merge("RGB", (r, g, b))
            else:
                out_img = img.convert("RGB")
        else:
            alpha = img.split()[-1] if img.mode == "RGBA" else Image.new("L", img.size, 255)
            out_img = Image.new("RGBA", img.size)
            out_img.putalpha(alpha)

        out = io.BytesIO()
        out_img.save(out, format="PNG")
        return out.getvalue(), "image/png"


def read_image(name: str, entry_id: str) -> Tuple[bytes, Dict[str, Any]]:
    path = resolve_vault(name)
    master = key_for(name)
    entry = vc.find_entry(vc.load_index(path, master), str(entry_id))
    if entry is None:
        raise VaultStoreError(f"No entry {entry_id} in {name}")
    return vc.read_blob(path, master, entry, "data"), _entry_payload(entry)


def compact(name: str) -> int:
    path = resolve_vault(name)
    return vc.compact(path, key_for(name))


CLIPSPACE_RE = re.compile(r"^clipspace-[a-z-]+-(?P<stamp>\d+)\.(?P<ext>png|jpg|jpeg|webp)$", re.I)


def _resolve_plaintext(reference: str) -> Path:
    """Resolve a reference ComfyUI wrote, restricted to its input and temp trees."""
    raw = str(reference or "").strip().replace("\\", "/")
    if not raw:
        raise VaultStoreError("No source given")

    kind = "input"
    match = re.match(r"^(?P<path>.*?)\s*\[(?P<type>input|temp|output)\]$", raw)
    if match:
        kind = match.group("type")
        raw = match.group("path").strip()

    base = folder_paths.get_directory_by_type(kind)
    if not base:
        raise VaultStoreError(f"Unknown folder: {kind}")

    root = Path(base).resolve()
    path = (root / raw).resolve()
    try:
        path.relative_to(root)
    except ValueError:
        raise VaultStoreError(f"Path escapes the {kind} directory")
    if not path.is_file():
        raise VaultStoreError(f"{raw} was not found in the {kind} folder")
    return path


def _sweep_clipspace(path: Path) -> List[str]:
    """Delete the whole set of scratch files one mask edit left in input/.

    They are the edited image in the clear, which is the thing this node exists
    to avoid leaving lying about. Only files matching the editor's own naming,
    sharing the timestamp of the one just absorbed, and sitting directly in the
    input folder are touched.
    """
    match = CLIPSPACE_RE.match(path.name)
    if not match or path.parent.resolve() != input_dir().resolve():
        return []

    removed = []
    for sibling in path.parent.glob(f"clipspace-*-{match.group('stamp')}.*"):
        if sibling.is_file() and CLIPSPACE_RE.match(sibling.name):
            try:
                sibling.unlink()
                removed.append(sibling.name)
            except OSError as e:
                log.warning("[darkilNodes.vault] could not remove %s: %s", sibling.name, e)
    return removed


def absorb(name: str, source: str, entry_id: str = "") -> Dict[str, Any]:
    """Take an edited copy back into the vault and wipe the plaintext behind it."""
    path = _resolve_plaintext(source)
    data = path.read_bytes()

    base = "image"
    if entry_id:
        try:
            entry = vc.find_entry(vc.load_index(resolve_vault(name), key_for(name)), str(entry_id))
            if entry:
                base = Path(str(entry.get("name") or "image")).stem
        except Exception:
            pass

    added = add_image(name, f"{base}_masked.png", data)
    swept = _sweep_clipspace(path)
    return {"entry": added, "removed": swept}
