"""Encrypted image container used by the vault image loader.

Layout
------
    header    80 bytes, plaintext, holds the KDF parameters and where the
              index currently lives
    blobs     each one `iv(16) || ciphertext || tag(32)`, encrypted on its own
    index     the same shape, holding the JSON catalogue of every entry

The index sits at the end of the file but is *found* through the header, not
through a trailer, and that is the whole point: adding an image appends its
blobs and a fresh index past everything that already exists, then rewrites two
8 byte header fields as the final step. A crash before that last write leaves
rubbish after the old index and a header still pointing at it, so the vault
reads exactly as it did before. Nothing already written is ever overwritten in
place.

Deleting an entry only drops it from the index, which leaves a hole; compact()
rewrites the file without the holes and is called when they grow past a
quarter of the file.

Cipher
------
AES-256-CTR with an encrypt-then-MAC HMAC-SHA256 tag, because that is the one
construction all three backends can produce identically - `cryptography`,
`pycryptodome`, or the pure Python fallback in aes_pure.py. Keys come from
PBKDF2-HMAC-SHA256 over the password, and the encryption key, the MAC key and
the password verifier are three separate derivations of that.
"""

import hashlib
import hmac
import json
import logging
import os
import secrets
import struct
import time
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple


log = logging.getLogger(__name__)


MAGIC = b"DKILVLT1"
VERSION = 1
KDF_PBKDF2_SHA256 = 1
DEFAULT_ITERATIONS = 200_000

HEADER_SIZE = 80
IV_SIZE = 16
TAG_SIZE = 32
KEY_SIZE = 32

INFO_ENC = b"darkil-vault-enc"
INFO_MAC = b"darkil-vault-mac"
INFO_VERIFY = b"darkil-vault-verify"

AAD_INDEX = b"index"

COMPACT_THRESHOLD = 0.25


class VaultError(Exception):
    """Anything wrong with a container: shape, version, or a failed tag."""


class BadPassword(VaultError):
    """The derived key does not match the verifier stored in the header."""


def _backend() -> Tuple[str, Callable[[bytes, bytes, bytes], bytes]]:
    """Pick the fastest AES-CTR available. All three produce the same bytes."""
    try:
        from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

        def _ctr(key: bytes, iv: bytes, data: bytes) -> bytes:
            return Cipher(algorithms.AES(key), modes.CTR(iv)).encryptor().update(data)

        return "cryptography", _ctr
    except Exception:
        pass

    try:
        try:
            from Cryptodome.Cipher import AES as _AES
            from Cryptodome.Util import Counter as _Counter
            name = "pycryptodomex"
        except Exception:
            from Crypto.Cipher import AES as _AES
            from Crypto.Util import Counter as _Counter
            name = "pycryptodome"

        def _ctr(key: bytes, iv: bytes, data: bytes) -> bytes:
            counter = _Counter.new(128, initial_value=int.from_bytes(iv, "big"))
            return _AES.new(key, _AES.MODE_CTR, counter=counter).encrypt(data)

        return name, _ctr
    except Exception:
        pass

    from . import aes_pure

    if not aes_pure.self_test():
        raise VaultError("The built-in AES implementation failed its self test")
    return "pure-python", aes_pure.ctr_xor


BACKEND_NAME, _ctr_xor = _backend()


def backend_name() -> str:
    return BACKEND_NAME


def derive_key(password: str, salt: bytes, iterations: int = DEFAULT_ITERATIONS) -> bytes:
    """Master key. Subkeys below are derived from it, never used directly."""
    return hashlib.pbkdf2_hmac(
        "sha256", str(password).encode("utf-8"), salt, int(iterations), dklen=KEY_SIZE
    )


def _subkey(master: bytes, info: bytes) -> bytes:
    return hmac.new(master, info, hashlib.sha256).digest()


def _verifier(master: bytes) -> bytes:
    return _subkey(master, INFO_VERIFY)


def _seal(master: bytes, plaintext: bytes, aad: bytes) -> bytes:
    iv = secrets.token_bytes(IV_SIZE)
    ciphertext = _ctr_xor(_subkey(master, INFO_ENC), iv, plaintext)
    tag = hmac.new(_subkey(master, INFO_MAC), iv + ciphertext + aad, hashlib.sha256).digest()
    return iv + ciphertext + tag


def _open(master: bytes, blob: bytes, aad: bytes) -> bytes:
    if len(blob) < IV_SIZE + TAG_SIZE:
        raise VaultError("Truncated block")

    iv, ciphertext, tag = blob[:IV_SIZE], blob[IV_SIZE:-TAG_SIZE], blob[-TAG_SIZE:]
    expected = hmac.new(_subkey(master, INFO_MAC), iv + ciphertext + aad, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected):
        raise VaultError("Block failed its integrity check: wrong key or damaged file")
    return _ctr_xor(_subkey(master, INFO_ENC), iv, ciphertext)


def _pack_header(salt: bytes, iterations: int, verifier: bytes,
                 index_offset: int, index_len: int) -> bytes:
    return struct.pack(
        "<8sHHI16s32sQQ",
        MAGIC, VERSION, KDF_PBKDF2_SHA256, int(iterations),
        salt, verifier, int(index_offset), int(index_len),
    )


def read_header(path: Path) -> Dict[str, Any]:
    with open(path, "rb") as f:
        raw = f.read(HEADER_SIZE)
    if len(raw) < HEADER_SIZE:
        raise VaultError("Not a vault file: too short")

    magic, version, kdf, iterations, salt, verifier, index_offset, index_len = struct.unpack(
        "<8sHHI16s32sQQ", raw
    )
    if magic != MAGIC:
        raise VaultError("Not a vault file: bad signature")
    if version != VERSION:
        raise VaultError(f"Unsupported vault version: {version}")
    if kdf != KDF_PBKDF2_SHA256:
        raise VaultError(f"Unsupported key derivation: {kdf}")

    return {
        "version": version,
        "iterations": iterations,
        "salt": salt,
        "verifier": verifier,
        "index_offset": index_offset,
        "index_len": index_len,
    }


def _write_index_pointer(path: Path, index_offset: int, index_len: int) -> None:
    """The commit. Two fields at a fixed offset, written last and alone."""
    with open(path, "r+b") as f:
        f.seek(HEADER_SIZE - 16)
        f.write(struct.pack("<QQ", int(index_offset), int(index_len)))
        f.flush()
        os.fsync(f.fileno())


def create(path: Path, password: str, iterations: int = DEFAULT_ITERATIONS) -> bytes:
    """Make a new empty vault and return its master key."""
    path = Path(path)
    if path.exists():
        raise VaultError(f"{path.name} already exists")

    salt = secrets.token_bytes(16)
    master = derive_key(password, salt, iterations)
    index_blob = _seal(master, _dump_index({"entries": []}), AAD_INDEX)

    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "wb") as f:
        f.write(_pack_header(salt, iterations, _verifier(master), HEADER_SIZE, len(index_blob)))
        f.write(index_blob)
        f.flush()
        os.fsync(f.fileno())

    return master


def unlock(path: Path, password: str) -> bytes:
    """Derive the master key and check it against the header verifier."""
    header = read_header(Path(path))
    master = derive_key(password, header["salt"], header["iterations"])
    if not hmac.compare_digest(_verifier(master), header["verifier"]):
        raise BadPassword("Wrong password")
    return master


def _dump_index(index: Dict[str, Any]) -> bytes:
    return json.dumps(index, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def load_index(path: Path, master: bytes) -> Dict[str, Any]:
    path = Path(path)
    header = read_header(path)
    with open(path, "rb") as f:
        f.seek(header["index_offset"])
        blob = f.read(header["index_len"])
    if len(blob) != header["index_len"]:
        raise VaultError("Vault index is truncated")

    index = json.loads(_open(master, blob, AAD_INDEX).decode("utf-8"))
    if not isinstance(index, dict) or not isinstance(index.get("entries"), list):
        raise VaultError("Vault index is malformed")
    return index


def entries(path: Path, master: bytes) -> List[Dict[str, Any]]:
    return load_index(path, master)["entries"]


def find_entry(index: Dict[str, Any], entry_id: str) -> Optional[Dict[str, Any]]:
    for entry in index.get("entries", []):
        if entry.get("id") == entry_id:
            return entry
    return None


def read_blob(path: Path, master: bytes, entry: Dict[str, Any], part: str) -> bytes:
    """Read one stored blob, `part` being 'data' or 'thumb'."""
    ref = entry.get(part)
    if not ref:
        raise VaultError(f"Entry {entry.get('id')} has no {part}")

    with open(Path(path), "rb") as f:
        f.seek(int(ref["offset"]))
        blob = f.read(int(ref["size"]))
    if len(blob) != int(ref["size"]):
        raise VaultError("Vault entry is truncated")

    return _open(master, blob, _aad(entry["id"], part))


def _aad(entry_id: str, part: str) -> bytes:
    return f"{entry_id}:{part}".encode("utf-8")


def add_entry(path: Path, master: bytes, name: str, data: bytes,
              info: Dict[str, Any], thumb: Optional[bytes] = None,
              added_at: Optional[float] = None) -> Dict[str, Any]:
    """Append one image and commit it by rewriting the index pointer last."""
    path = Path(path)
    index = load_index(path, master)

    entry_id = secrets.token_hex(8)
    entry: Dict[str, Any] = {
        "id": entry_id,
        "name": str(name),
        "added_at": float(added_at if added_at is not None else time.time()),
        "info": dict(info or {}),
    }

    data_blob = _seal(master, data, _aad(entry_id, "data"))
    thumb_blob = _seal(master, thumb, _aad(entry_id, "thumb")) if thumb else None

    with open(path, "r+b") as f:
        f.seek(0, os.SEEK_END)
        cursor = f.tell()

        entry["data"] = {"offset": cursor, "size": len(data_blob)}
        f.write(data_blob)
        cursor += len(data_blob)

        if thumb_blob:
            entry["thumb"] = {"offset": cursor, "size": len(thumb_blob)}
            f.write(thumb_blob)
            cursor += len(thumb_blob)

        index["entries"].append(entry)
        index_blob = _seal(master, _dump_index(index), AAD_INDEX)
        index_offset = cursor
        f.write(index_blob)
        f.flush()
        os.fsync(f.fileno())

    _write_index_pointer(path, index_offset, len(index_blob))
    return entry


def delete_entry(path: Path, master: bytes, entry_id: str) -> bool:
    path = Path(path)
    index = load_index(path, master)

    kept = [e for e in index["entries"] if e.get("id") != entry_id]
    if len(kept) == len(index["entries"]):
        return False
    index["entries"] = kept

    _rewrite_index(path, master, index)

    if _waste_ratio(path, index) > COMPACT_THRESHOLD:
        compact(path, master)
    return True


def _rewrite_index(path: Path, master: bytes, index: Dict[str, Any]) -> None:
    blob = _seal(master, _dump_index(index), AAD_INDEX)
    with open(path, "r+b") as f:
        f.seek(0, os.SEEK_END)
        offset = f.tell()
        f.write(blob)
        f.flush()
        os.fsync(f.fileno())
    _write_index_pointer(path, offset, len(blob))


def _waste_ratio(path: Path, index: Dict[str, Any]) -> float:
    total = Path(path).stat().st_size
    if total <= HEADER_SIZE:
        return 0.0
    used = HEADER_SIZE
    for entry in index.get("entries", []):
        for part in ("data", "thumb"):
            ref = entry.get(part)
            if ref:
                used += int(ref["size"])
    return max(0.0, (total - used) / total)


def compact(path: Path, master: bytes) -> int:
    """Rewrite the vault without the holes left by deletes. Returns bytes freed."""
    path = Path(path)
    header = read_header(path)
    index = load_index(path, master)
    before = path.stat().st_size

    temp = path.with_suffix(path.suffix + ".compact")
    new_entries: List[Dict[str, Any]] = []

    try:
        with open(temp, "wb") as out, open(path, "rb") as src:
            out.write(_pack_header(header["salt"], header["iterations"],
                                   header["verifier"], HEADER_SIZE, 0))
            cursor = HEADER_SIZE

            for entry in index["entries"]:
                moved = {k: v for k, v in entry.items() if k not in ("data", "thumb")}
                for part in ("data", "thumb"):
                    ref = entry.get(part)
                    if not ref:
                        continue
                    src.seek(int(ref["offset"]))
                    blob = src.read(int(ref["size"]))
                    if len(blob) != int(ref["size"]):
                        raise VaultError("Vault entry is truncated")
                    out.write(blob)
                    moved[part] = {"offset": cursor, "size": len(blob)}
                    cursor += len(blob)
                new_entries.append(moved)

            index_blob = _seal(master, _dump_index({"entries": new_entries}), AAD_INDEX)
            index_offset = cursor
            out.write(index_blob)
            out.flush()
            os.fsync(out.fileno())

        with open(temp, "r+b") as f:
            f.seek(HEADER_SIZE - 16)
            f.write(struct.pack("<QQ", index_offset, len(index_blob)))
            f.flush()
            os.fsync(f.fileno())

        os.replace(temp, path)
    except Exception:
        temp.unlink(missing_ok=True)
        raise

    return before - path.stat().st_size
