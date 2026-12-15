"""Search metadata only: tags never participate in a font rendering snapshot."""
from __future__ import annotations

import io
import re
from html import unescape
from typing import Any

from fontTools.ttLib import TTFont


def normalize_font_tags(tags: list[str]) -> list[str]:
    if len(tags) > 48:
        raise ValueError("태그는 최대 48개까지 저장할 수 있습니다.")
    result: list[str] = []
    for tag in tags:
        value = " ".join(tag.strip().lstrip("#").split())
        if not value:
            continue
        if len(value) > 40:
            raise ValueError("태그는 각각 40자 이하여야 합니다.")
        if value.casefold() not in {item.casefold() for item in result}:
            result.append(value)
    return result


def noonnu_feature_tags(html: str, links: list[tuple[str, str]]) -> list[str]:
    shape = re.search(r">형태</span>\s*<span[^>]*>([^<]+)</span>", html)
    tags = [unescape(shape[1]).strip()] if shape else []
    tags.extend(label.strip() for href, label in links if href.startswith("/index?search=") and label.strip())
    return normalize_font_tags(tags[:40])


def describe_font_tags(content: bytes, *, weight: int, style: str, source: dict[str, Any]) -> list[str]:
    google = source.get("google_fonts") or {}
    noonnu = source.get("noonnu") or {}
    tags = list(noonnu.get("tags") or [])
    category = {
        "sans-serif": "고딕", "serif": "명조", "handwriting": "손글씨",
        "display": "장식체", "monospace": "고정폭",
    }.get(str(google.get("category", "")).lower().replace(" ", "-"))
    if category:
        tags.append(category)
    if noonnu:
        tags.append("눈누")
    if google:
        tags.append("Google Fonts")
        for subset, tag in {"korean": "한글", "latin": "라틴", "japanese": "일본어", "chinese-simplified": "중국어 간체", "chinese-traditional": "중국어 번체", "arabic": "아랍어", "cyrillic": "키릴", "greek": "그리스어", "devanagari": "데바나가리", "thai": "태국어", "hebrew": "히브리어"}.items():
            if subset in google.get("subsets", []):
                tags.append(tag)
    try:
        with TTFont(io.BytesIO(content), lazy=True) as font:
            cmap = font.getBestCmap() or {} if "cmap" in font else {}
            if 0xAC00 in cmap:
                tags.append("한글")
            if all(code in cmap for code in (65, 90, 97, 122)):
                tags.append("라틴")
            if "post" in font and font["post"].isFixedPitch:
                tags.append("고정폭")
            if any(table in font for table in ("COLR", "CBDT", "sbix", "SVG ")):
                tags.append("컬러")
            if 0x1F600 in cmap:
                tags.append("이모지")
            if not category and not noonnu.get("tags") and "OS/2" in font:
                panose = font["OS/2"].panose
                if panose.bFamilyType == 2:
                    if 2 <= panose.bSerifStyle <= 10:
                        tags.append("명조")
                    elif 11 <= panose.bSerifStyle <= 15:
                        tags.append("고딕")
                elif panose.bFamilyType in {3, 4, 5}:
                    tags.append({3: "손글씨", 4: "장식체", 5: "기호"}[panose.bFamilyType])
    except Exception:
        # Missing optional classification tables do not invalidate a valid face.
        pass
    tags.extend([f"굵기 {weight}", "가는 글씨" if weight <= 300 else "굵은 글씨" if weight >= 600 else "보통 굵기"])
    if style == "italic":
        tags.append("이탤릭")
    return normalize_font_tags(tags)
