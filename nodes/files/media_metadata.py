"""Taking metadata out of media files, containers and byte strings.

ComfyUI stamps the workflow into everything it saves, each format in its own
way: tEXt chunks in PNG, EXIF tags in WEBP, Vorbis comments or ID3 frames in
audio, container tags in video. This module takes such a file apart and puts it
back without those parts.

The image formats are handled by walking their chunk or segment structure, so
the pixels are copied byte for byte and nothing is re-encoded. Containers go
through PyAV as a stream copy, which is also lossless, but the file is rebuilt
by the muxer rather than by us.

Anything the module does not recognise is left alone. Every entry point either
returns a clean result or reports that it changed nothing; none of them raise
on a file they cannot parse.
"""

import io
import logging
import os
import struct
from pathlib import Path
from typing import List, Optional, Tuple


log = logging.getLogger(__name__)


Result = Tuple[bytes, List[str]]


PNG_SIGNATURE = b"\x89PNG\r\n\x1a\n"

PNG_DROP = (b"tEXt", b"zTXt", b"iTXt", b"eXIf", b"tIME")


def _png_keyword(chunk_type: bytes, payload: bytes) -> str:
    """The keyword a text chunk carries, for the report."""
    name = chunk_type.decode("ascii", "replace")
    if chunk_type not in (b"tEXt", b"zTXt", b"iTXt"):
        return f"png:{name}"
    keyword = payload.split(b"\x00", 1)[0]
    try:
        keyword = keyword.decode("latin-1")
    except Exception:
        keyword = ""
    return f"png:{name}({keyword})" if keyword else f"png:{name}"


def _strip_png(data: bytes) -> Optional[Result]:
    if not data.startswith(PNG_SIGNATURE):
        return None

    out = bytearray(PNG_SIGNATURE)
    removed: List[str] = []
    pos = len(PNG_SIGNATURE)
    total = len(data)
    saw_iend = False

    while pos + 8 <= total:
        length = struct.unpack(">I", data[pos:pos + 4])[0]
        chunk_type = data[pos + 4:pos + 8]
        end = pos + 12 + length  # length + type + payload + crc
        if end > total:
            return None  # truncated, better not to rewrite it at all
        if chunk_type in PNG_DROP:
            removed.append(_png_keyword(chunk_type, data[pos + 8:pos + 8 + length]))
        else:
            out += data[pos:end]
        pos = end
        if chunk_type == b"IEND":
            saw_iend = True
            break

    if not saw_iend:
        return None
    if pos != total:
        removed.append(f"png:trailing({total - pos} bytes)")

    return bytes(out), removed


JPEG_KEEP_APP = (0xE0, 0xE2, 0xEE)

JPEG_APP_NAMES = {
    0xE1: "exif/xmp",
    0xED: "photoshop/iptc",
}


def _jpeg_label(marker: int, payload: bytes) -> str:
    if marker == 0xFE:
        return "jpeg:comment"
    name = JPEG_APP_NAMES.get(marker)
    if not name:
        tag = payload.split(b"\x00", 1)[0][:16]
        name = tag.decode("latin-1", "replace") if tag.isascii() else ""
    index = marker - 0xE0
    return f"jpeg:APP{index}({name})" if name else f"jpeg:APP{index}"


def _strip_jpeg(data: bytes) -> Optional[Result]:
    if not data.startswith(b"\xff\xd8"):
        return None

    out = bytearray(b"\xff\xd8")
    removed: List[str] = []
    pos = 2
    total = len(data)

    while pos + 2 <= total:
        if data[pos] != 0xFF:
            return None
        marker = data[pos + 1]
        if marker == 0xFF:
            pos += 1  # fill byte, allowed before any marker
            continue
        if marker == 0x01 or 0xD0 <= marker <= 0xD9:
            out += data[pos:pos + 2]
            pos += 2
            continue
        if marker == 0xDA:
            out += data[pos:]
            pos = total
            break
        if pos + 4 > total:
            return None
        length = struct.unpack(">H", data[pos + 2:pos + 4])[0]
        end = pos + 2 + length
        if length < 2 or end > total:
            return None
        drop = marker == 0xFE or (0xE0 <= marker <= 0xEF and marker not in JPEG_KEEP_APP)
        if drop:
            removed.append(_jpeg_label(marker, data[pos + 4:end]))
        else:
            out += data[pos:end]
        pos = end

    if pos != total:
        return None
    return bytes(out), removed


VP8X_EXIF_XMP = 0x0C


def _strip_webp(data: bytes) -> Optional[Result]:
    if len(data) < 12 or data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        return None

    declared = struct.unpack("<I", data[4:8])[0] + 8
    total = min(declared, len(data))
    chunks: List[bytes] = []
    removed: List[str] = []
    pos = 12

    while pos + 8 <= total:
        fourcc = data[pos:pos + 4]
        size = struct.unpack("<I", data[pos + 4:pos + 8])[0]
        end = pos + 8 + size + (size & 1)
        if end > total:
            return None
        if fourcc in (b"EXIF", b"XMP "):
            removed.append(f"webp:{fourcc.decode('ascii').strip()}")
        else:
            chunk = bytearray(data[pos:end])
            if fourcc == b"VP8X" and size >= 1:
                chunk[8] &= ~VP8X_EXIF_XMP
            chunks.append(bytes(chunk))
        pos = end

    if pos != total:
        return None
    if not removed:
        return data, []

    body = b"".join(chunks)
    return b"RIFF" + struct.pack("<I", 4 + len(body)) + b"WEBP" + body, removed


GIF_KEEP_APPS = (b"NETSCAPE", b"ANIMEXTS")


def _gif_skip_subblocks(data: bytes, pos: int, total: int) -> Optional[int]:
    """Walk a chain of length prefixed sub blocks up to its terminator."""
    while pos < total:
        size = data[pos]
        pos += 1
        if size == 0:
            return pos
        pos += size
    return None


def _strip_gif(data: bytes) -> Optional[Result]:
    if len(data) < 13 or data[:6] not in (b"GIF87a", b"GIF89a"):
        return None

    packed = data[10]
    pos = 13
    if packed & 0x80:
        pos += 3 * (2 ** ((packed & 0x07) + 1))
    if pos > len(data):
        return None

    out = bytearray(data[:pos])
    removed: List[str] = []
    total = len(data)

    while pos < total:
        block = data[pos]

        if block == 0x3B:  # trailer
            out.append(0x3B)
            pos += 1
            break

        if block == 0x21:  # extension
            if pos + 2 > total:
                return None
            label = data[pos + 1]
            start = pos
            end = _gif_skip_subblocks(data, pos + 2, total)
            if end is None:
                return None
            keep = True
            if label == 0xFE:
                keep = False
                removed.append("gif:comment")
            elif label == 0xFF:
                name = data[start + 3:start + 3 + 11] if data[start + 2] == 11 else b""
                keep = name.startswith(GIF_KEEP_APPS)
                if not keep:
                    tag = name.decode("latin-1", "replace").strip()
                    removed.append(f"gif:application({tag})" if tag else "gif:application")
            if keep:
                out += data[start:end]
            pos = end
            continue

        if block == 0x2C:  # image descriptor
            if pos + 10 > total:
                return None
            local = data[pos + 9]
            cursor = pos + 10
            if local & 0x80:
                cursor += 3 * (2 ** ((local & 0x07) + 1))  # local colour table
            cursor += 1  # LZW minimum code size
            if cursor > total:
                return None
            end = _gif_skip_subblocks(data, cursor, total)
            if end is None:
                return None
            out += data[pos:end]
            pos = end
            continue

        return None

    return bytes(out), removed


WRITE_FORMAT_BY_EXT = {
    ".mp4": "mp4",
    ".m4v": "mp4",
    ".mov": "mov",
    ".mkv": "matroska",
    ".webm": "webm",
    ".avi": "avi",
    ".flv": "flv",
    ".ts": "mpegts",
    ".mp3": "mp3",
    ".flac": "flac",
    ".wav": "wav",
    ".ogg": "ogg",
    ".oga": "ogg",
    ".opus": "opus",
    ".m4a": "ipod",
    ".aac": "adts",
}

WRITE_FORMAT_BY_DEMUXER = {
    "mov,mp4,m4a,3gp,3g2,mj2": "mp4",
    "mp3": "mp3",
    "flac": "flac",
    "wav": "wav",
    "ogg": "ogg",
    "avi": "avi",
    "flv": "flv",
    "mpegts": "mpegts",
}

WEBM_CODECS = ("vp8", "vp9", "av1", "opus", "vorbis")

CONTAINER_EXTENSIONS = tuple(WRITE_FORMAT_BY_EXT)

STRUCTURAL_TAGS = frozenset({
    "major_brand", "minor_version", "compatible_brands",
    "encoder", "handler_name", "vendor_id", "language",
})


def _container_magic(data: bytes) -> bool:
    """Whether these bytes open with something PyAV is likely to demux."""
    if len(data) < 12:
        return False
    if data[4:8] == b"ftyp":
        return True
    return data.startswith((
        b"\x1a\x45\xdf\xa3",
        b"OggS",
        b"fLaC",
        b"ID3",
        b"\xff\xfb", b"\xff\xf3", b"\xff\xf2",
    )) or (data[:4] == b"RIFF" and data[8:12] in (b"WAVE", b"AVI "))


def _tags_of(holder) -> dict:
    try:
        return dict(holder.metadata or {})
    except Exception:
        return {}


def _container_report(container) -> List[str]:
    """What this container is carrying that a rewrite would take away.

    The input is the honest place to look. Reading the tags back off the output
    would credit us with removing `encoder` and the mp4 brand fields, which the
    muxer puts straight back, and would miss the Vorbis comment in an ogg file,
    which PyAV hands over as stream metadata rather than container metadata.
    """
    report: List[str] = []
    for key in _tags_of(container):
        if key.lower() not in STRUCTURAL_TAGS:
            report.append(f"container:{key}")
    for stream in container.streams:
        for key in _tags_of(stream):
            if key.lower() not in STRUCTURAL_TAGS:
                report.append(f"{stream.type} stream:{key}")
    return report


def _clear_stream_metadata(stream) -> None:
    """Belt and braces: PyAV does not copy tags through a stream template, but
    saying so here means it stays true if that ever changes."""
    if not _tags_of(stream):
        return
    try:
        stream.metadata = {}
    except Exception:
        log.debug("[darkilNodes.media_metadata] Could not clear tags on a %s stream", stream.type)


def _pick_write_format(container, ext: str) -> Optional[str]:
    if ext:
        chosen = WRITE_FORMAT_BY_EXT.get(ext.lower())
        if chosen:
            return chosen
    name = container.format.name
    if name in ("matroska,webm", "matroska", "webm"):
        codecs = set()
        for stream in container.streams:
            try:
                codecs.add(stream.codec_context.name)
            except Exception:
                pass
        return "webm" if codecs and codecs.issubset(WEBM_CODECS) else "matroska"
    return WRITE_FORMAT_BY_DEMUXER.get(name)


def _remux(source, destination, ext: str) -> Optional[List[str]]:
    """Stream copy source into destination, leaving every tag behind.

    A fresh output container starts with no metadata, so the work is simply to
    not copy any: the tags on the container and the ones the stream templates
    carry over. Returns the report, or None when the container is one we do not
    write.
    """
    import av

    if isinstance(source, io.BytesIO):
        source.seek(0)

    with av.open(source, mode="r") as inp:
        write_format = _pick_write_format(inp, ext)
        if not write_format:
            log.debug("[darkilNodes.media_metadata] No muxer known for '%s'", inp.format.name)
            return None

        removed = _container_report(inp)
        if not removed:
            return []  # nothing here worth rewriting the file for

        with av.open(destination, mode="w", format=write_format) as out:
            stream_map = {}
            for stream in inp.streams:
                if stream.type not in ("video", "audio", "subtitle"):
                    continue
                if stream.codec_context is None:
                    log.warning(
                        "[darkilNodes.media_metadata] Skipping %s stream %d with no codec context",
                        stream.type, stream.index,
                    )
                    continue
                out_stream = out.add_stream_from_template(template=stream, opaque=True)
                _clear_stream_metadata(out_stream)
                stream_map[stream] = out_stream

            if not stream_map:
                raise ValueError("nothing in this container could be copied")

            for packet in inp.demux():
                if packet.stream not in stream_map:
                    continue
                if not packet.size:
                    continue
                packet.stream = stream_map[packet.stream]
                out.mux(packet)

    return removed


def _strip_container_bytes(data: bytes) -> Optional[Result]:
    if not _container_magic(data):
        return None
    buffer = io.BytesIO()
    try:
        removed = _remux(io.BytesIO(data), buffer, "")
    except Exception as e:
        log.warning("[darkilNodes.media_metadata] Could not rewrite the container: %s", e)
        return None
    if removed is None:
        return None
    if not removed:
        return data, []
    return buffer.getvalue(), removed


IMAGE_PARSERS = (_strip_png, _strip_jpeg, _strip_webp, _strip_gif)

MEDIA_EXTENSIONS = CONTAINER_EXTENSIONS + (
    ".png", ".jpg", ".jpeg", ".jpe", ".webp", ".gif",
)


def strip_bytes(data: bytes) -> Optional[Result]:
    """Clean one media file held in memory.

    Returns the new bytes with a report of what came out, or None when the
    bytes are not a format this module handles.
    """
    if not isinstance(data, (bytes, bytearray, memoryview)):
        return None
    data = bytes(data)
    if len(data) < 12:
        return None

    for parser in IMAGE_PARSERS:
        try:
            result = parser(data)
        except Exception as e:
            log.warning("[darkilNodes.media_metadata] %s failed: %s", parser.__name__, e)
            return None
        if result is not None:
            return result

    return _strip_container_bytes(data)


def looks_like_media(path: Path) -> bool:
    return path.suffix.lower() in MEDIA_EXTENSIONS


def strip_file(path: Path) -> List[str]:
    """Clean one file where it lies. Returns what was removed, empty if nothing.

    The new file is written next to the old one and moved over it, so a failure
    halfway through leaves the original intact.
    """
    suffix = path.suffix.lower()
    temp_path = path.with_name(path.name + ".dkclean")

    try:
        if suffix in WRITE_FORMAT_BY_EXT:
            # Containers can be long; remux straight to disk rather than
            # holding both copies in memory.
            removed = _remux(str(path), str(temp_path), suffix)
            if removed is None:
                return []
            if not removed:
                temp_path.unlink(missing_ok=True)
                return []
            os.replace(str(temp_path), str(path))
            return removed

        data = path.read_bytes()
        result = strip_bytes(data)
        if result is None:
            return []
        cleaned, removed = result
        if not removed:
            return []
        temp_path.write_bytes(cleaned)
        os.replace(str(temp_path), str(path))
        return removed
    except Exception as e:
        log.warning("[darkilNodes.media_metadata] Could not clean '%s': %s", path, e)
        return []
    finally:
        try:
            temp_path.unlink(missing_ok=True)
        except Exception:
            pass


def strip_video(video, temp_dir: Path, stem: str = "video"):
    """Clean a VIDEO object by remuxing it into a fresh file with no tags.

    Returns (new video, report). The original object comes back untouched when
    there is nothing to do or the container is one we do not write.
    """
    from comfy_api.input_impl import VideoFromFile

    try:
        source = video.get_stream_source()
    except Exception as e:
        log.warning("[darkilNodes.media_metadata] Could not open the video: %s", e)
        return video, []

    ext = ""
    if isinstance(source, (str, os.PathLike)):
        ext = os.path.splitext(os.fspath(source))[1].lower()

    temp_dir.mkdir(parents=True, exist_ok=True)
    target = temp_dir / f"{stem}_nometa{ext or '.mp4'}"
    index = 1
    while target.exists():
        target = temp_dir / f"{stem}_nometa_{index}{ext or '.mp4'}"
        index += 1

    try:
        removed = _remux(source, str(target), ext)
    except Exception as e:
        log.warning("[darkilNodes.media_metadata] Could not rewrite the video: %s", e)
        try:
            target.unlink(missing_ok=True)
        except Exception:
            pass
        return video, []

    if removed is None:
        target.unlink(missing_ok=True)
        return video, []
    if not removed:
        target.unlink(missing_ok=True)
        return video, []

    return VideoFromFile(str(target)), removed
