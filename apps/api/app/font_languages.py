"""Versioned language coverage derived from the actual Unicode cmap, not tags."""
from __future__ import annotations

import hashlib
import io
import json
import struct
from functools import lru_cache
from pathlib import Path
from typing import Any
from collections.abc import Callable

from fontTools.ttLib import TTFont, newTable
from fontTools.ttLib.sfnt import calcChecksum


@lru_cache(maxsize=1)
def _catalog() -> dict[str, Any]:
    data = Path(__file__).with_name("font_languages.v1.json").read_bytes()
    result = json.loads(data)
    result["revision"] = result["version"] + ":" + hashlib.sha256(data).hexdigest()[:12]
    return result


@lru_cache(maxsize=1)
def _required() -> dict[str, frozenset[int]]:
    return {entry["code"]: frozenset(entry["codepoints"]) for entry in _catalog()["languages"]}


def language_catalog() -> dict[str, Any]:
    return {"revision": _catalog()["revision"], "source": _catalog()["source"],
            "languages": [{"code": entry["code"], "label": entry["label"], "sample": entry["sample"],
                           "required_count": len(entry["codepoints"])} for entry in _catalog()["languages"]]}


def codepoints_from_tables(cmap_data: bytes, maxp_data: bytes) -> set[int]:
    if len(cmap_data) < 4:
        raise ValueError("truncated cmap")
    table_count = struct.unpack_from(">H", cmap_data, 2)[0]
    if 4 + table_count * 8 > len(cmap_data):
        raise ValueError("truncated cmap directory")
    for index in range(table_count):
        offset = struct.unpack_from(">I", cmap_data, 8 + index * 8)[0]
        if offset + 2 > len(cmap_data):
            raise ValueError("invalid cmap offset")
        if struct.unpack_from(">H", cmap_data, offset)[0] in {12, 13}:
            if offset + 16 > len(cmap_data):
                raise ValueError("truncated Unicode cmap")
            groups = struct.unpack_from(">I", cmap_data, offset + 12)[0]
            if offset + 16 + groups * 12 > len(cmap_data):
                raise ValueError("truncated Unicode cmap groups")
            total = 0
            for group in range(groups):
                start, end = struct.unpack_from(">II", cmap_data, offset + 16 + group * 12)
                total += end - start + 1
                if start > end or end > 0x10FFFF or total > 0x110000:
                    raise ValueError("invalid Unicode cmap range")
    if len(maxp_data) < 6:
        raise ValueError("font maxp table is missing or truncated")
    glyph_count = struct.unpack_from(">H", maxp_data, 4)[0]
    if not glyph_count:
        raise ValueError("font contains no glyphs")
    # Explicit synthetic names avoid reading outlines/post tables. Glyph IDs
    # outside maxp and mappings to glyph zero must not count as support.
    names = [".notdef", *[f"gid{i}" for i in range(1, glyph_count)]]
    with TTFont() as font:
        font.setGlyphOrder(names)
        table = newTable("cmap")
        table.decompile(cmap_data, font)
        mapping = table.getBestCmap()
        if mapping is None:
            raise ValueError("font contains no Unicode character map")
        real_names = set(names[1:])
        return {code for code, glyph in mapping.items() if glyph in real_names and 0 <= code <= 0x10FFFF}


def analyze_codepoints(points: set[int], sha256: str) -> dict[str, Any]:
    covered = {code: len(required & points) for code, required in _required().items()}
    return {"revision": _catalog()["revision"], "sha256": sha256, "status": "ready",
            "supported": [code for code, required in _required().items() if covered[code] == len(required)],
            "covered": {code: count for code, count in covered.items() if count}}


def analyze_font_languages(content: bytes, sha256: str) -> dict[str, Any]:
    try:
        with TTFont(io.BytesIO(content), lazy=True) as font:
            points = codepoints_from_tables(font.getTableData("cmap"), font.getTableData("maxp"))
        return analyze_codepoints(points, sha256)
    except Exception:
        # Old/non-Unicode faces remain usable; absence of evidence is never a
        # positive language result and never inferred from their editable tags.
        return {"revision": _catalog()["revision"], "sha256": sha256, "status": "unavailable", "supported": [], "covered": {}}


def analyze_font_ranges(read_range: Callable[[int, int], bytes], size: int, sha256: str) -> dict[str, Any]:
    """Read just the SFNT directory, cmap and maxp; validate table checksums."""
    header = read_range(0, min(size, 4108))
    if len(header) < 12 or header[:4] not in {b"\x00\x01\x00\x00", b"OTTO", b"true", b"typ1"}:
        raise ValueError("invalid SFNT header")
    count = struct.unpack_from(">H", header, 4)[0]
    if not 1 <= count <= 256 or 12 + count * 16 > len(header):
        raise ValueError("invalid SFNT directory")
    tables = {}
    for i in range(count):
        tag, checksum, offset, length = struct.unpack_from(">4sIII", header, 12 + i * 16)
        if tag not in {b"cmap", b"maxp"}:
            continue
        if length > 4 * 1024 * 1024 or offset + length > size:
            raise ValueError("invalid character table range")
        data = header[offset:offset + length] if offset + length <= len(header) else read_range(offset, length)
        if len(data) != length or calcChecksum(data) != checksum:
            raise ValueError("character table checksum mismatch")
        tables[tag] = data
    if not {b"cmap", b"maxp"} <= tables.keys():
        raise ValueError("missing Unicode character tables")
    return analyze_codepoints(codepoints_from_tables(tables[b"cmap"], tables[b"maxp"]), sha256)
