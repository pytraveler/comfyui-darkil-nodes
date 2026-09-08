"""Storage backend for the temporary image loader.

Files live under <ComfyUI temp>/darkil_temp_images/<bucket>/. ComfyUI wipes its
whole temp directory both on start and on exit (main.py cleanup_temp), so the
uploads disappear together with the server session, which is exactly what this
node promises. The extra cleanup here only covers buckets a user drops by hand.
"""

import io
import logging
import re
import shutil
from pathlib import Path
from typing import Any, Dict, List, Optional

from PIL import Image

import folder_paths  # comfy import

from .image_info import describe_pil, format_info_line


log = logging.getLogger(__name__)


ROOT_SUBDIR = "darkil_temp_images"

ALLOWED_EXTENSIONS = {
    ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif", ".tif", ".tiff",
}

BUCKET_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")

UNSAFE_NAME_CHARS = re.compile(r"[^A-Za-z0-9._ ()-]")

MAX_NAME_LENGTH = 96

ANNOTATION_RE = re.compile(r"^(?P<path>.*?)\s*\[(?P<type>input|output|temp)\]$")


class TempStoreError(Exception):
    """Raised for any rejected path or unreadable upload."""


def root_dir() -> Path:
    return Path(folder_paths.get_temp_directory()) / ROOT_SUBDIR


def is_valid_bucket(bucket: str) -> bool:
    return bool(bucket) and bool(BUCKET_RE.match(bucket))


def bucket_dir(bucket: str, create: bool = False) -> Path:
    if not is_valid_bucket(bucket):
        raise TempStoreError(f"Invalid bucket name: {bucket!r}")
    path = root_dir() / bucket
    if create:
        path.mkdir(parents=True, exist_ok=True)
    return path


def safe_filename(filename: str) -> str:
    """Strip any directory part and everything that has no place in a name."""
    name = Path(str(filename or "")).name
    name = UNSAFE_NAME_CHARS.sub("_", name).strip()
    if not name or name in (".", ".."):
        name = "image.png"

    stem, dot, ext = name.rpartition(".")
    if not dot:
        stem, ext = name, "png"
    ext = ext.lower()
    if f".{ext}" not in ALLOWED_EXTENSIONS:
        raise TempStoreError(f"Unsupported image extension: .{ext}")

    stem = stem[:MAX_NAME_LENGTH] or "image"
    return f"{stem}.{ext}"


def unique_path(directory: Path, filename: str) -> Path:
    candidate = directory / filename
    if not candidate.exists():
        return candidate

    stem = candidate.stem
    suffix = candidate.suffix
    index = 1
    while True:
        candidate = directory / f"{stem}_{index}{suffix}"
        if not candidate.exists():
            return candidate
        index += 1


def resolve_value(value: str) -> Path:
    """Turn a widget value into a checked absolute path.

    Accepts what this node writes, `darkil_temp_images/<bucket>/<name> [temp]`,
    the older `<bucket>/<name>` that saved workflows may still carry, and an
    annotated path into any of ComfyUI's own folders.
    """
    raw = str(value or "").strip().replace("\\", "/")
    if not raw:
        raise TempStoreError("No image selected")

    match = ANNOTATION_RE.match(raw)
    annotation = match.group("type") if match else None
    path_part = (match.group("path") if match else raw).strip()

    parts = [p for p in path_part.split("/") if p]
    if not parts:
        raise TempStoreError(f"Malformed image reference: {value!r}")

    name = parts[-1]
    if name != Path(name).name or name in (".", ".."):
        raise TempStoreError(f"Invalid image name: {name!r}")
    if Path(name).suffix.lower() not in ALLOWED_EXTENSIONS:
        raise TempStoreError(f"Unsupported image extension: {name!r}")

    if parts[0] == ROOT_SUBDIR:
        parts = parts[1:]
    if len(parts) == 2 and annotation in (None, "temp") and is_valid_bucket(parts[0]):
        return _under(root_dir(), f"{parts[0]}/{name}",
                      "Path escapes the temporary image directory")

    if annotation:
        base = folder_paths.get_directory_by_type(annotation)
        if base:
            return _under(Path(base), "/".join(parts),
                          f"Path escapes the {annotation} directory")

    raise TempStoreError(f"Malformed image reference: {value!r}")


def _under(root: Path, relative: str, message: str) -> Path:
    root = root.resolve()
    path = (root / relative).resolve()
    try:
        path.relative_to(root)
    except ValueError:
        raise TempStoreError(message)
    return path


def canonical_value(bucket: str, name: str) -> str:
    """The widget value for a stored file.

    Written as an annotated path relative to the temp folder because that is
    the one shape ComfyUI's own tooling reads correctly. The mask editor, for
    one, ignores the preview URL and re-derives the file from this string,
    defaulting the folder to `input` when no `[type]` is on the end - which is
    how a temp file ends up being looked for in the wrong place.
    """
    return f"{ROOT_SUBDIR}/{bucket}/{name} [temp]"


def describe_file(path: Path) -> Dict[str, Any]:
    """Header-only read: PIL does not decode pixels for size and format."""
    with Image.open(path) as img:
        info = describe_pil(img, file_size=path.stat().st_size)
    info["name"] = path.name
    info["info_line"] = format_info_line(info)
    return info


def list_items(bucket: str) -> List[Dict[str, Any]]:
    try:
        directory = bucket_dir(bucket)
    except TempStoreError:
        return []
    if not directory.is_dir():
        return []

    items: List[Dict[str, Any]] = []
    for path in sorted(directory.iterdir(), key=lambda p: p.name.lower()):
        if not path.is_file() or path.suffix.lower() not in ALLOWED_EXTENSIONS:
            continue
        try:
            item = describe_file(path)
        except Exception as e:
            log.warning("[darkilNodes.TempStore] skipping %s: %s", path.name, e)
            continue
        item["value"] = canonical_value(bucket, path.name)
        item["mtime"] = path.stat().st_mtime
        items.append(item)

    items.sort(key=lambda i: (i["mtime"], i["name"].lower()))
    return items


def list_all_values() -> List[str]:
    """Every stored image as a widget value, used to fill the combo."""
    root = root_dir()
    if not root.is_dir():
        return []

    values: List[str] = []
    for bucket_path in root.iterdir():
        if not bucket_path.is_dir() or not is_valid_bucket(bucket_path.name):
            continue
        for path in bucket_path.iterdir():
            if path.is_file() and path.suffix.lower() in ALLOWED_EXTENSIONS:
                values.append(canonical_value(bucket_path.name, path.name))
    return sorted(values)


def save_upload(bucket: str, filename: str, data: bytes) -> Dict[str, Any]:
    if not data:
        raise TempStoreError("Empty upload")

    try:
        with Image.open(io.BytesIO(data)) as probe:
            probe.verify()
    except Exception as e:
        raise TempStoreError(f"Not a readable image: {e}")

    directory = bucket_dir(bucket, create=True)
    target = unique_path(directory, safe_filename(filename))
    target.write_bytes(data)

    item = describe_file(target)
    item["value"] = canonical_value(bucket, target.name)
    item["mtime"] = target.stat().st_mtime
    return item


def delete_item(bucket: str, name: str) -> bool:
    path = resolve_value(f"{bucket}/{name}")
    if not path.is_file():
        return False
    path.unlink()
    return True


def clear_bucket(bucket: str) -> int:
    directory = bucket_dir(bucket)
    if not directory.is_dir():
        return 0
    removed = len([p for p in directory.iterdir() if p.is_file()])
    shutil.rmtree(directory, ignore_errors=True)
    return removed


def signature(path: Optional[Path]) -> str:
    """Cheap change marker for IS_CHANGED: size plus modification time."""
    if path is None or not path.is_file():
        return "missing"
    stat = path.stat()
    return f"{stat.st_size}:{stat.st_mtime_ns}"
