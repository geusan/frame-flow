import io
import struct
import pytest
from copy import deepcopy

from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
from app.font_languages import analyze_font_languages, analyze_font_ranges, codepoints_from_tables, language_catalog, _required
from app.font_registry import font_snapshots
from app.database import SessionLocal


def font_file(points, missing=()):
    builder = FontBuilder(1000, isTTF=True)
    order = [".notdef", *[f"g{point}" for point in sorted(points)]]
    builder.setupGlyphOrder(order)
    builder.setupCharacterMap({p: ".notdef" if p in missing else f"g{p}" for p in points})
    pen = TTGlyphPen(None)
    pen.moveTo((10, 0)); pen.lineTo((400, 0)); pen.lineTo((400, 600)); pen.closePath()
    builder.setupGlyf({name: pen.glyph() for name in order})
    builder.setupHorizontalMetrics({name: (500, 0) for name in order})
    builder.setupHorizontalHeader(ascent=800, descent=-200)
    builder.setupNameTable({"familyName": "Coverage Fixture", "styleName": "Regular", "psName": "CoverageFixture"})
    builder.setupOS2(sTypoAscender=800, sTypoDescender=-200, usWinAscent=800, usWinDescent=200)
    builder.setupPost()
    output = io.BytesIO(); builder.save(output)
    return output.getvalue()


def test_one_hangul_syllable_is_not_korean_language_support():
    result = analyze_font_languages(font_file(_required()["en"] | {ord("가")}), "digest")
    assert "en" in result["supported"]
    assert "ko" not in result["supported"]
    assert result["covered"]["ko"] == 1


def test_missing_glyphs_are_not_counted_and_ranges_match_full_analysis():
    points = _required()["en"]
    content = font_file(points, missing={ord("A")})
    full = analyze_font_languages(content, "digest")
    assert "en" not in full["supported"]
    assert full["covered"]["en"] == len(points) - 1
    assert analyze_font_ranges(lambda start, length: content[start:start + length], len(content), "digest") == full


def test_large_character_map_reads_only_tables_and_detects_corruption():
    content = font_file(_required()["ko"])
    reads = []
    def read(start, length):
        reads.append((start, length))
        return content[start:start + length]
    result = analyze_font_ranges(read, len(content), "digest")
    assert "ko" in result["supported"]
    assert result == analyze_font_languages(content, "digest")
    assert sum(length for _, length in reads) < len(content)
    def corrupt(start, length):
        data = read(start, length)
        return data[:-1] + bytes([data[-1] ^ 1]) if start else data
    with pytest.raises(ValueError, match="checksum"):
        analyze_font_ranges(corrupt, len(content), "digest")


def test_out_of_unicode_range_is_rejected_before_expansion():
    cmap = struct.pack('>HHHHI', 0, 1, 3, 10, 12) + struct.pack('>HHIIIIII', 12, 0, 28, 0, 1, 0, 0xFFFFFFFF, 1)
    with pytest.raises(ValueError, match="Unicode cmap range"):
        codepoints_from_tables(cmap, struct.pack('>IH', 0x5000, 2))


def test_tags_and_profile_edits_do_not_change_computed_language_or_snapshot(client):
    response = client.post("/fonts", files={"file": ("font.ttf", font_file(_required()["en"]), "font/ttf")})
    assert response.status_code == 201, response.text
    font = response.json()
    assert font["language_support"]["supported"] == analyze_font_languages(font_file(_required()["en"]), font["sha256"])["supported"]
    with SessionLocal() as db:
        before = deepcopy(font_snapshots(db, {font["id"]}))
    changed = client.patch('/fonts/' + font["id"], json={"tags": ["한국어", "일본어"]}).json()
    assert changed["language_support"] == font["language_support"]
    assert "ko" not in changed["language_support"]["supported"]
    with SessionLocal() as db:
        assert font_snapshots(db, {font["id"]}) == before
    successor = client.patch('/fonts/' + font["id"], json={"size_adjust": 1.1}).json()
    assert successor["language_support"] == font["language_support"]
    catalog = client.get('/fonts/languages').json()
    assert catalog["revision"] == language_catalog()["revision"]
    assert len(catalog["languages"]) == 42
    assert client.get('/fonts/page', params={"language": "ko"}).json()['total'] == 0
    english = client.get('/fonts/page', params={"language": "en", "tag": "한국어", "limit": 1}).json()
    assert english['total'] == 1 and english['items'][0]['id'] == successor['id']
    assert client.get('/fonts/facets').json()['languages']['en'] == 1
    assert client.get('/fonts/facets', params={"include_retired": True}).json()['languages']['en'] == 2
    pinned = client.get('/fonts/selected', params={"ids": [font['id']]}).json()
    assert pinned[0]['id'] == font['id'] and pinned[0]['lifecycle'] == 'RETIRED'
