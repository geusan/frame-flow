from __future__ import annotations

from typing import Any, Callable

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ...contexts.references.application import (
    CreateReferenceSetCommand,
    ImportReferenceCommand,
    InspectReferencesCommand,
)
from ...contexts.references.domain import ReferenceNotFoundError, ReferenceValidationError
from ...database import (
    ArtifactRecord,
    ReferenceRecord,
    ReferenceSetRecord,
    SessionLocal,
)
from ...domain import ReferenceImportRequest, ReferenceMetadata
from ...reference_ingest import ReferenceIngestError, get_reference_provider, render_proxy
from ...service import audit, canonicalize_url, create_artifact, new_id
from ...storage import artifact_content_url


class LegacySqlAlchemyReferenceOperations:
    """Strangler adapter around reference ingestion and persistence."""

    def __init__(
        self,
        session_factory: Callable[[], Session] = SessionLocal,
    ) -> None:
        self._session_factory = session_factory

    def inspect(self, command: InspectReferencesCommand) -> list[ReferenceMetadata]:
        results: list[ReferenceMetadata] = []
        provider = get_reference_provider()
        with self._session_factory() as db:
            for raw_url in command.urls:
                try:
                    inspected = provider.inspect(raw_url)
                    canonical = canonicalize_url(inspected.canonical_url)
                except (ValueError, ReferenceIngestError) as exc:
                    raise ReferenceValidationError(str(exc)) from exc
                existing = db.scalar(
                    select(ReferenceRecord).where(
                        ReferenceRecord.canonical_url == canonical
                    )
                )
                results.append(
                    ReferenceMetadata(
                        canonical_url=canonical,
                        source_id=inspected.source_id,
                        title=inspected.title,
                        creator=inspected.creator,
                        duration_ms=inspected.duration_ms,
                        width=inspected.width,
                        height=inspected.height,
                        has_subtitles=inspected.has_subtitles,
                        estimated_bytes=inspected.estimated_bytes,
                        thumbnail_url=inspected.thumbnail_url,
                        duplicate_reference_id=existing.id if existing else None,
                    )
                )
        return results

    def import_reference(self, command: ImportReferenceCommand) -> dict[str, Any]:
        payload = ReferenceImportRequest.model_validate(command.values)
        try:
            canonical = canonicalize_url(payload.metadata.canonical_url)
        except (ValueError, RuntimeError) as exc:
            raise ReferenceValidationError(str(exc)) from exc
        with self._session_factory() as db:
            existing = db.scalar(
                select(ReferenceRecord).where(
                    ReferenceRecord.canonical_url == canonical
                )
            )
            if existing:
                return {
                    "reference_id": existing.id,
                    "deduplicated": True,
                    "artifact_ids": [],
                }
            provider = get_reference_provider()
            try:
                inspected = provider.inspect(canonical)
                downloaded = provider.download(canonical, max_duration_seconds=600)
                proxy = render_proxy(downloaded.video)
            except ReferenceIngestError as exc:
                raise ReferenceValidationError(str(exc)) from exc
            reference = ReferenceRecord(
                id=new_id("ref"),
                canonical_url=canonical,
                source_id=inspected.source_id,
                title=inspected.title,
                creator=inspected.creator,
                duration_ms=inspected.duration_ms,
                rights_basis=payload.rights_basis,
                allow_generation_input=payload.allow_generation_input,
                allow_direct_asset_use=payload.allow_direct_asset_use,
                status="ready",
                metadata_json={
                    **payload.metadata.model_dump(mode="json"),
                    "inspected": inspected.__dict__,
                },
            )
            db.add(reference)
            artifacts = [
                create_artifact(
                    db,
                    "ReferenceOriginal",
                    metadata={
                        "access_scope": "reference-analyzer-only",
                        "reference_id": reference.id,
                    },
                    content=downloaded.video,
                    content_type=downloaded.video_content_type,
                    filename="original.mp4",
                ),
                create_artifact(
                    db,
                    "ProxyVideo",
                    metadata={
                        "width": 540,
                        "height": 960,
                        "reference_id": reference.id,
                    },
                    content=proxy,
                    content_type="video/mp4",
                    filename="proxy.mp4",
                ),
                create_artifact(
                    db,
                    "Thumbnail",
                    metadata={"reference_id": reference.id},
                    content=downloaded.thumbnail,
                    content_type=downloaded.thumbnail_content_type,
                    filename=(
                        "thumbnail."
                        f"{downloaded.thumbnail_content_type.split('/')[-1]}"
                    ),
                ),
            ]
            if downloaded.subtitle:
                artifacts.append(
                    create_artifact(
                        db,
                        "Subtitle",
                        schema_id="subtitle.source.v1",
                        metadata={"reference_id": reference.id},
                        content=downloaded.subtitle,
                        content_type=(
                            downloaded.subtitle_content_type
                            or "application/x-subrip"
                        ),
                        filename="subtitle.srt",
                    )
                )
            audit(
                db,
                "reference.imported",
                reference.id,
                {"rights_basis": payload.rights_basis},
            )
            db.commit()
            return {
                "reference_id": reference.id,
                "deduplicated": False,
                "artifact_ids": [artifact.id for artifact in artifacts],
            }

    def list_references(self) -> list[dict[str, Any]]:
        return self._list_references()["items"]

    def list_references_page(self, limit: int, offset: int, q: str = "", rights: str = "all", status: str = "all") -> dict[str, Any]:
        return self._list_references(limit, offset, q, rights, status)

    def _list_references(self, limit: int | None = None, offset: int = 0, q: str = "", rights: str = "all", status: str = "all") -> dict[str, Any]:
        with self._session_factory() as db:
            statement = select(ReferenceRecord)
            if q.strip():
                statement = statement.where(func.lower(ReferenceRecord.title + " " + ReferenceRecord.creator).contains(q.strip().lower(), autoescape=True))
            if rights != "all":
                statement = statement.where(ReferenceRecord.rights_basis == rights)
            if status != "all":
                statement = statement.where(ReferenceRecord.status == status)
            total = db.scalar(select(func.count()).select_from(statement.subquery()))
            statement = statement.order_by(ReferenceRecord.created_at.desc(), ReferenceRecord.id.desc())
            if limit is not None:
                offset = min(offset, max(0, ((total - 1) // limit) * limit))
                statement = statement.offset(offset).limit(limit)
            rows = db.scalars(statement).all()
            stats = dict(db.execute(select(ReferenceRecord.status, func.count()).group_by(ReferenceRecord.status)).all())
            summary = {
                "total": sum(stats.values()),
                "ready": stats.get("ready", 0) + stats.get("analyzed", 0),
                "processing": stats.get("processing", 0),
                "approved": db.scalar(select(func.count()).select_from(ReferenceRecord).where(ReferenceRecord.allow_generation_input.is_(True))),
            }
            thumbnails = db.scalars(
                select(ArtifactRecord).where(ArtifactRecord.type == "Thumbnail", ArtifactRecord.metadata_json["reference_id"].as_string().in_([row.id for row in rows]))
            ).all()
            thumbnail_by_reference = {
                str(artifact.metadata_json.get("reference_id")): artifact.id
                for artifact in thumbnails
                if artifact.metadata_json.get("reference_id")
            }
            items = [
                {
                    "id": row.id,
                    "created_at": row.created_at,
                    "title": row.title,
                    "creator": row.creator,
                    "duration_ms": row.duration_ms,
                    "rights_basis": row.rights_basis,
                    "allow_generation_input": row.allow_generation_input,
                    "status": row.status,
                    "metadata": row.metadata_json,
                    "thumbnail_url": (
                        artifact_content_url(thumbnail_by_reference[row.id])
                        if row.id in thumbnail_by_reference
                        else None
                    ),
                }
                for row in rows
            ]

            return {"items": items, "total": total, "offset": offset, "limit": limit, "has_more": offset + len(items) < total, "summary": summary}

    def create_set(self, command: CreateReferenceSetCommand) -> dict[str, Any]:
        with self._session_factory() as db:
            known = set(
                db.scalars(
                    select(ReferenceRecord.id).where(
                        ReferenceRecord.id.in_(command.reference_ids)
                    )
                ).all()
            )
            missing = set(command.reference_ids) - known
            if missing:
                raise ReferenceNotFoundError(
                    f"unknown references: {sorted(missing)}"
                )
            record = ReferenceSetRecord(
                id=new_id("refset"),
                name=command.name,
                reference_ids=command.reference_ids,
            )
            db.add(record)
            db.commit()
            return {
                "id": record.id,
                "name": record.name,
                "reference_ids": record.reference_ids,
            }
