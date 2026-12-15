"""Convert complete downloaded font faces to static renderer-compatible SFNT."""
from __future__ import annotations

import io
import re
import struct

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

from .contexts.administration.domain import AdministrationPayloadTooLargeError, AdministrationValidationError
from .font_registry import FONT_MAX_BYTES, inspect_font


def normalize_downloaded_font(content: bytes, *, weight: int | None = None, family_name: str | None = None) -> tuple[bytes, str]:
    if len(content) > FONT_MAX_BYTES:
        raise AdministrationPayloadTooLargeError("폰트 파일이 96 MB를 초과합니다.")
    signature = content[:4]
    if signature not in {b"wOFF", b"wOF2"}:
        try:
            inspected = inspect_font(content)
        except ValueError:
            if not family_name:
                raise
            inspected = None
        if inspected and inspected.family_name == "WebSubsetFont":
            raise AdministrationValidationError("일부 글자만 포함된 웹 미리보기 파일입니다. 전체 TTF/OTF 파일을 선택해 주세요.")
        with TTFont(io.BytesIO(content), lazy=True) as font:
            if "fvar" not in font and inspected:
                return content, "none"
    elif len(content) < 20 or not 12 <= struct.unpack_from(">I", content, 16)[0] <= FONT_MAX_BYTES:
        raise AdministrationPayloadTooLargeError("압축 해제한 폰트 크기가 허용 범위를 벗어납니다.")
    try:
        with TTFont(io.BytesIO(content), recalcTimestamp=False, recalcBBoxes=False) as font:
            restored_name = False
            if family_name and "name" in font and not (font["name"].getDebugName(1) or font["name"].getDebugName(16)):
                # Several publisher WOFFs strip family IDs while retaining the
                # PostScript name. Recover only the absent IDs from their CSS.
                for name_id in (1, 16):
                    font["name"].setName(family_name, name_id, 3, 1, 0x0409)
                restored_name = True
            variable = "fvar" in font
            if "fvar" in font:
                if weight is None:
                    raise AdministrationValidationError("가변 폰트는 적용할 굵기를 선택해 주세요.")
                axes = {axis.axisTag: axis.defaultValue for axis in font["fvar"].axes}
                weight_axis = next((axis for axis in font["fvar"].axes if axis.axisTag == "wght"), None)
                if weight_axis:
                    if not weight_axis.minValue <= weight <= weight_axis.maxValue:
                        raise AdministrationValidationError("가변 폰트가 지원하지 않는 굵기입니다.")
                    axes["wght"] = weight
                # Some published STAT tables reference names absent on one
                # platform (Wanted Sans 1.0.1). Pin the outlines independently
                # and give each static weight consistent, distinct face names.
                original_ps = font["name"].getDebugName(6) or "FontInstance"
                original_style = font["name"].getDebugName(17) or font["name"].getDebugName(2) or ""
                instantiateVariableFont(font, axes, inplace=True, updateFontNames=False)
                style_name = {100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium", 600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black", 1000: "ExtraBlack"}.get(weight, f"Weight{weight}")
                if "italic" in original_style.lower() or "oblique" in original_style.lower():
                    style_name += " Italic"
                family = font["name"].getDebugName(16) or font["name"].getDebugName(1) or "Font"
                postscript = re.sub(r"[^A-Za-z0-9-]", "", original_ps)[:48] + f"-w{weight}"
                values = {2: style_name, 17: style_name, 4: f"{family} {style_name}", 6: postscript}
                for record in list(font["name"].names):
                    if record.nameID in values:
                        value = values[record.nameID]
                        if record.platformID == 1 and not value.isascii():
                            value = postscript if record.nameID == 4 else style_name
                        font["name"].setName(value, record.nameID, record.platformID, record.platEncID, record.langID)
                for name_id, value in values.items():
                    font["name"].setName(value, name_id, 3, 1, 0x0409)
            font.flavor = None
            output = io.BytesIO()
            font.save(output, reorderTables=False)
            normalized = output.getvalue()
        if len(normalized) > FONT_MAX_BYTES:
            raise AdministrationPayloadTooLargeError("압축 해제한 폰트가 96 MB를 초과합니다.")
        inspected = inspect_font(normalized)
        if inspected.family_name == "WebSubsetFont":
            raise AdministrationValidationError("일부 글자만 포함된 웹 미리보기 파일입니다. 전체 TTF/OTF 파일을 선택해 주세요.")
        conversion = "variable-to-sfnt.v1" if variable else "woff2-to-sfnt.v1" if signature == b"wOF2" else "woff-to-sfnt.v1" if signature == b"wOFF" else "sfnt.v1"
        return normalized, conversion + ("+family-name.v1" if restored_name else "")
    except (AdministrationValidationError, AdministrationPayloadTooLargeError):
        raise
    except Exception as exc:
        raise AdministrationValidationError("웹폰트를 자막용 파일로 변환하지 못했습니다. 원본 TTF/OTF를 등록해 주세요.") from exc
