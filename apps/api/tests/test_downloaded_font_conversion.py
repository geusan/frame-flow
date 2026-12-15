import io
import json

import pytest
from fontTools.ttLib import TTFont

from app.font_conversion import normalize_downloaded_font
from app.font_registry import inspect_font
from app import google_fonts
from test_font_registry_and_caption_documents import minimal_font


def test_family_names_stripped_from_webfont_are_restored_from_source_css():
    with TTFont(io.BytesIO(minimal_font()), recalcTimestamp=False, recalcBBoxes=False) as font:
        font["name"].names = [name for name in font["name"].names if name.nameID not in {1, 16}]
        font.flavor = "woff"
        output = io.BytesIO()
        font.save(output)
    restored, conversion = normalize_downloaded_font(output.getvalue(), family_name="Publisher Family")
    assert inspect_font(restored).family_name == "Publisher Family"
    assert inspect_font(restored).postscript_name == "FrameflowTestSans-Regular"
    assert conversion == "woff-to-sfnt.v1+family-name.v1"
    with pytest.raises(Exception):
        normalize_downloaded_font(output.getvalue())


def test_official_manifest_fallback_only_downloads_matching_complete_google_font(monkeypatch):
    url = "https://fonts.gstatic.com/s/fixture/v1/font.ttf"
    calls = []
    def download(address, *, max_bytes):
        calls.append(address)
        if address.startswith("https://fonts.google.com/download/list?"):
            return json.dumps({"manifest": {"fileRefs": [
                {"filename": "Font-Regular.ttf", "url": "https://private.example/font.ttf"},
                {"filename": "Font-Bold.ttf", "url": url},
                {"filename": "Font-Regular.ttf", "url": url},
            ]}}).encode()
        assert address == url
        return minimal_font()
    monkeypatch.setattr(google_fonts, "_download", download)
    assert google_fonts._download_official_face("Font", 400, False) == (url, minimal_font())
    assert len(calls) == 2


def test_language_tags_do_not_assume_every_noonnu_font_has_korean():
    from app.font_tags import describe_font_tags
    assert "한글" not in describe_font_tags(minimal_font(), weight=400, style="normal", source={"noonnu": {"tags": ["영문"]}})


@pytest.mark.parametrize("table,flag", [("OS/2", 1), ("head", 2)])
def test_italic_flags_are_honored_when_the_subfamily_name_says_regular(table, flag):
    with TTFont(io.BytesIO(minimal_font()), recalcTimestamp=False, recalcBBoxes=False) as face:
        if table == "OS/2":
            face[table].fsSelection = flag
        else:
            face[table].macStyle = flag
        output = io.BytesIO()
        face.save(output)
    assert inspect_font(output.getvalue()).subfamily_name == "Regular"
    assert inspect_font(output.getvalue()).style == "italic"
