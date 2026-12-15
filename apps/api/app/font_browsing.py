"""Bounded font pages; search and coverage filters run over the whole registry."""
from collections import Counter
from typing import Any
import re

from sqlalchemy import String, cast, exists, func, or_, select
from sqlalchemy.orm import Session

from .database import FontRecord, ArtifactRecord
from .font_languages import language_catalog
from .font_registry import get_fonts_by_ids
from .contexts.administration.domain import AdministrationValidationError

SEARCH_ALIASES = {"영문": "라틴", "영어": "라틴", "바탕": "명조", "세리프": "명조", "산세리프": "고딕", "sans": "고딕", "sans-serif": "고딕", "serif": "명조", "monospace": "고정폭", "handwriting": "손글씨", "display": "장식체", "bold": "굵은 글씨", "italic": "이탤릭", "korean": "한글"}


def _array(db: Session, column, *, objects=False):
    if db.get_bind().dialect.name == "postgresql":
        function = func.json_array_elements if objects else func.json_array_elements_text
        return function(column).table_valued("value").render_derived()
    return func.json_each(column).table_valued("key", "value")


def _field(db: Session, expression, key: str):
    return expression.op("->>")(key) if db.get_bind().dialect.name == "postgresql" else func.json_extract(expression, '$.' + key)


def _literal_pattern(value: str) -> str:
    return '%' + value.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_') + '%'


def browse_fonts(db: Session, *, q="", tag="", language="", include_partial=False, include_retired=False, offset=0, limit=12) -> dict[str, Any]:
    filters = [] if include_retired else [FontRecord.lifecycle == "ACTIVE"]
    tags = _array(db, FontRecord.tags_json)
    aliases = _array(db, FontRecord.catalog_sources_json, objects=True)
    alias_name = _field(db, aliases.c.value, "name")
    if tag:
        filters.append(exists(select(1).select_from(tags).where(tags.c.value == tag)))
    for term in filter(None, re.split(r"[\s,#]+", q.lower())):
        alternatives = []
        for word in dict.fromkeys([term, SEARCH_ALIASES.get(term, term)]):
            pattern = _literal_pattern(word)
            alternatives.extend(column.ilike(pattern, escape='\\') for column in [FontRecord.display_name, FontRecord.family_name, FontRecord.subfamily_name, cast(FontRecord.weight, String)])
            alternatives.append(exists(select(1).select_from(tags).where(tags.c.value.ilike(pattern, escape='\\'))))
            alternatives.append(exists(select(1).select_from(aliases).where(alias_name.ilike(pattern, escape='\\'))))
        filters.append(or_(*alternatives))
    if language:
        catalog = language_catalog()
        entry = next((entry for entry in catalog["languages"] if entry["code"] == language), None)
        if not entry:
            raise AdministrationValidationError("지원하지 않는 언어 필터입니다.")
        support = FontRecord.language_support_json
        filters.extend([support["status"].as_string() == "ready", support["revision"].as_string() == catalog["revision"],
                        exists(select(1).where(ArtifactRecord.id == FontRecord.artifact_id, ArtifactRecord.sha256 == support["sha256"].as_string()))])
        if include_partial:
            filters.append(support["covered"][language].as_integer() * 2 >= entry["required_count"])
        else:
            supported = _array(db, support["supported"])
            filters.append(exists(select(1).select_from(supported).where(supported.c.value == language)))
    total = db.scalar(select(func.count()).select_from(FontRecord).where(*filters)) or 0
    offset = min(offset, max(0, ((total - 1) // limit) * limit))
    ids = db.scalars(select(FontRecord.id).where(*filters).order_by(FontRecord.display_name, FontRecord.weight, FontRecord.created_at, FontRecord.id).offset(offset).limit(limit)).all()
    return {"items": get_fonts_by_ids(db, ids, include_retired=include_retired), "total": total, "offset": offset, "limit": limit, "has_more": offset + limit < total}


def font_facets(db: Session, *, include_retired=False) -> dict[str, Any]:
    catalog = language_catalog()
    statement = select(FontRecord.lifecycle, FontRecord.tags_json, FontRecord.language_support_json, ArtifactRecord.sha256).join(ArtifactRecord, ArtifactRecord.id == FontRecord.artifact_id)
    if not include_retired:
        statement = statement.where(FontRecord.lifecycle == "ACTIVE")
    tags, supported, partial = Counter(), Counter(), Counter()
    total = active = unverified = 0
    for lifecycle, values, coverage, sha256 in db.execute(statement):
        total += 1
        active += lifecycle == "ACTIVE"
        tags.update(set(values or []))
        coverage = coverage or {}
        if coverage.get("status") != "ready" or coverage.get("revision") != catalog["revision"] or coverage.get("sha256") != sha256:
            unverified += 1
            continue
        supported.update(coverage.get("supported") or [])
        for language in catalog["languages"]:
            if (coverage.get("covered", {}).get(language["code"], 0)) * 2 >= language["required_count"]:
                partial[language["code"]] += 1
    return {"total": total, "active": active, "tags": sorted(tags), "languages": dict(supported), "partial_languages": dict(partial), "unverified": unverified, "revision": catalog["revision"]}


def registered_catalog_variants(db: Session, source: str, keys: list[str]) -> dict[str, dict[str, str]]:
    """Only look up families visible on this catalog page; return IDs, not files."""
    if not keys:
        return {}
    field = "family" if source == "google" else "id"
    metadata_key = "google_fonts" if source == "google" else "noonnu"
    aliases = _array(db, FontRecord.catalog_sources_json, objects=True)
    alias_match = exists(select(1).select_from(aliases).where(_field(db, aliases.c.value, "source") == source, cast(_field(db, aliases.c.value, field), String).in_(keys)))
    primary_ids = select(ArtifactRecord.id).where(cast(ArtifactRecord.metadata_json[metadata_key][field].as_string(), String).in_(keys))
    conditions = [alias_match, FontRecord.artifact_id.in_(primary_ids)]
    if source == "google":
        conditions.append(FontRecord.family_name.in_(keys))
    ids = db.scalars(select(FontRecord.id).where(FontRecord.lifecycle == "ACTIVE", or_(*conditions)).order_by(FontRecord.profile_version.desc(), FontRecord.created_at.desc(), FontRecord.id)).all()
    result = {key: {} for key in keys}
    for font in get_fonts_by_ids(db, ids, include_retired=False):
        for ref in font["catalog_sources"]:
            key = str(ref.get(field, ""))
            if ref["source"] == source and key in result:
                result[key].setdefault(ref["variant"], font["id"])
        if source == "google" and font["family_name"] in result:
            result[font["family_name"]].setdefault(str(font["weight"]) + ("i" if font["style"] == "italic" else ""), font["id"])
    return result
