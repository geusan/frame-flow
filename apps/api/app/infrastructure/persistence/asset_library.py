"""SQL-paginated media library over immutable artifacts and mutable sidecars."""
from collections import defaultdict
from typing import Any

from sqlalchemy import and_, case, delete, exists, func, or_, select

from ...contexts.artifacts.domain import ArtifactNotFoundError, ArtifactValidationError
from ...contexts.artifacts.library_models import CollectionCreate, LibraryBatch, LibraryFilters, LibraryQuery, StackCreate
from ...database import (
    ArtifactEdgeRecord, ArtifactRecord, AssetCollectionMemberRecord, AssetCollectionRecord,
    AssetLibraryRecord, AssetStackRecord, AssetTagRecord, SessionLocal,
)
from ...service import new_id
from ...storage import artifact_content_url

MEDIA_TYPES = {"Image", "Video", "FinalVideo", "Audio"}


def library_facts():
    a, library, meta = ArtifactRecord, AssetLibraryRecord, ArtifactRecord.metadata_json
    source = func.coalesce(func.nullif(meta["source"].as_string(), ""), case(
        (or_(a.producer_node_run_id.is_not(None), meta["experiment_id"].as_string().is_not(None)), "generated"), else_="artifact"))
    filename = func.coalesce(func.nullif(meta["filename"].as_string(), ""), func.nullif(meta["output"]["title"].as_string(), ""), a.type + " · " + func.substr(a.id, 1, 10))
    frame = or_(meta["capture"]["timestamp_ms"].as_float().is_not(None), meta["output_role"].as_string() == "extracted_frame")
    segment = or_(meta["start_seconds"].as_float().is_not(None), meta["output_role"].as_string().in_(["video_segment", "speech_segment"]), source == "video_split")
    auto_extent = case((frame, "frame"), (segment, "segment"), else_="unknown")
    auto_role = case(
        (a.type == "FinalVideo", "result"),
        (source.in_(["canvas_upload", "canvas_url_import", "reference_account_ingest"]), "source"),
        (or_(frame, segment), "intermediate"), else_="unknown")
    return select(
        a.id, a.type, a.created_at, filename.label("filename"), source.label("source"),
        func.coalesce(func.nullif(library.title, ""), filename).label("title"),
        library.title.label("custom_title"),
        func.coalesce(library.role, auto_role).label("role"),
        func.coalesce(library.extent, auto_extent).label("extent"),
        library.role.label("role_override"), library.extent.label("extent_override"),
        func.coalesce(library.preferred, False).label("preferred"),
        func.coalesce(library.archived, False).label("archived"),
        func.coalesce(library.reviewed, False).label("reviewed"),
        library.stack_id, AssetStackRecord.name.label("stack_name"), AssetStackRecord.kind.label("stack_kind"),
    ).outerjoin(library, library.artifact_id == a.id).outerjoin(AssetStackRecord, AssetStackRecord.id == library.stack_id).subquery()


class SqlAlchemyAssetLibrary:
    def __init__(self, session_factory=SessionLocal):
        self.sessions = session_factory

    @staticmethod
    def _require_media(db, ids):
        ids = list(dict.fromkeys(ids))
        rows = db.scalars(select(ArtifactRecord).where(ArtifactRecord.id.in_(ids))).all()
        if len(rows) != len(ids):
            raise ArtifactNotFoundError("자산을 찾을 수 없습니다. 목록을 새로고침해 주세요.")
        if any(row.type not in MEDIA_TYPES for row in rows):
            raise ArtifactValidationError("영상, 이미지, 오디오만 정리할 수 있습니다.")
        return rows

    @staticmethod
    def _sidecar(db, artifact_id):
        row = db.get(AssetLibraryRecord, artifact_id)
        if row is None:
            row = AssetLibraryRecord(artifact_id=artifact_id)
            db.add(row)
        return row

    def page(self, query: LibraryQuery):
        with self.sessions() as db:
            facts = library_facts()
            c = facts.c
            filters = LibraryFilters.model_validate(query.model_dump(include=set(LibraryFilters.model_fields)))
            conditions = [c.type.in_(query.types.split(","))]
            if query.collection_id:
                collection = db.get(AssetCollectionRecord, query.collection_id)
                if not collection:
                    raise ArtifactNotFoundError("모음을 찾을 수 없습니다.")
                if collection.filters_json is not None:
                    # Saved conditions are evaluated at read time, so new assets join automatically.
                    saved = LibraryFilters.model_validate(collection.filters_json)
                    conditions.extend(self._conditions(c, saved, include_view=True))
                else:
                    conditions.append(c.id.in_(select(AssetCollectionMemberRecord.artifact_id).where(AssetCollectionMemberRecord.collection_id == collection.id)))
            if query.stack_id:
                conditions.append(c.stack_id == query.stack_id)
            conditions.extend(self._conditions(c, filters, include_view=False))
            summary = dict(db.execute(select(
                func.count().label("total"),
                func.coalesce(func.sum(case((and_(~c.archived, or_(c.preferred, c.role == "result")), 1), else_=0)), 0).label("results"),
                func.coalesce(func.sum(case((~c.archived, 1), else_=0)), 0).label("all"),
                func.coalesce(func.sum(case((and_(~c.archived, ~c.reviewed, ~c.preferred), 1), else_=0)), 0).label("inbox"),
                func.coalesce(func.sum(case((c.archived, 1), else_=0)), 0).label("archived"),
            ).select_from(facts).where(*conditions)).mappings().one())
            conditions.append(self._view(c, filters.view))
            order = [c.created_at.desc(), c.id.desc()]
            if filters.sort == "oldest":
                order = [c.created_at.asc(), c.id.asc()]
            elif filters.sort == "name":
                order = [func.lower(c.title).asc(), c.id.asc()]
            filtered = select(c.id, c.created_at, c.title,
                func.row_number().over(partition_by=func.coalesce(c.stack_id, c.id), order_by=[c.preferred.desc(), *order]).label("position"),
            ).where(*conditions).subquery()
            match_total = db.scalar(select(func.count()).select_from(filtered))
            listing = select(filtered)
            if filters.grouped and not query.stack_id:
                listing = listing.where(filtered.c.position == 1)
            entries = listing.subquery()
            total = db.scalar(select(func.count()).select_from(entries))
            offset = min(query.offset, max(0, ((total - 1) // query.limit) * query.limit))
            entry_order = [entries.c.created_at.desc(), entries.c.id.desc()]
            if filters.sort == "oldest":
                entry_order = [entries.c.created_at.asc(), entries.c.id.asc()]
            elif filters.sort == "name":
                entry_order = [func.lower(entries.c.title).asc(), entries.c.id.asc()]
            ids = db.scalars(select(entries.c.id).order_by(*entry_order).offset(offset).limit(query.limit)).all()
            return {"items": self._present(db, ids), "total": total, "asset_total": match_total,
                "offset": offset, "limit": query.limit, "has_more": offset + len(ids) < total, "counts": summary}

    @staticmethod
    def _view(c, view):
        if view == "results":
            return and_(~c.archived, or_(c.preferred, c.role == "result"))
        if view == "inbox":
            return and_(~c.archived, ~c.reviewed, ~c.preferred)
        return c.archived if view == "archived" else ~c.archived

    def _conditions(self, c, filters, *, include_view):
        conditions = []
        if filters.q:
            term = filters.q.lower()
            tag_match = exists(select(AssetTagRecord.artifact_id).where(AssetTagRecord.artifact_id == c.id, func.lower(AssetTagRecord.tag).contains(term, autoescape=True)))
            conditions.append(or_(func.lower(c.title + " " + c.filename + " " + c.source).contains(term, autoescape=True), tag_match))
        if filters.role:
            conditions.append(c.role == filters.role)
        if filters.extent:
            conditions.append(c.extent == filters.extent)
        if filters.tag:
            conditions.append(c.id.in_(select(AssetTagRecord.artifact_id).where(AssetTagRecord.tag == filters.tag)))
        if include_view:
            conditions.append(self._view(c, filters.view))
        return conditions

    def _present(self, db, ids):
        if not ids:
            return []
        facts = library_facts()
        info = {row["id"]: dict(row) for row in db.execute(select(facts).where(facts.c.id.in_(ids))).mappings()}
        artifacts = {row.id: row for row in db.scalars(select(ArtifactRecord).where(ArtifactRecord.id.in_(ids)))}
        tags, collections = defaultdict(list), defaultdict(list)
        for row in db.scalars(select(AssetTagRecord).where(AssetTagRecord.artifact_id.in_(ids)).order_by(AssetTagRecord.tag)):
            tags[row.artifact_id].append(row.tag)
        for artifact_id, collection_id, name in db.execute(select(AssetCollectionMemberRecord.artifact_id, AssetCollectionRecord.id, AssetCollectionRecord.name).join(AssetCollectionRecord).where(AssetCollectionMemberRecord.artifact_id.in_(ids))):
            collections[artifact_id].append({"id": collection_id, "name": name})
        parent_counts = dict(db.execute(select(ArtifactEdgeRecord.child_artifact_id, func.count()).where(ArtifactEdgeRecord.child_artifact_id.in_(ids)).group_by(ArtifactEdgeRecord.child_artifact_id)).all())
        child_counts = dict(db.execute(select(ArtifactEdgeRecord.parent_artifact_id, func.count()).where(ArtifactEdgeRecord.parent_artifact_id.in_(ids)).group_by(ArtifactEdgeRecord.parent_artifact_id)).all())
        stack_ids = {row["stack_id"] for row in info.values() if row["stack_id"]}
        sizes = dict(db.execute(select(AssetLibraryRecord.stack_id, func.count()).where(AssetLibraryRecord.stack_id.in_(stack_ids)).group_by(AssetLibraryRecord.stack_id)).all()) if stack_ids else {}
        result = []
        for asset_id in ids:
            item, artifact = info[asset_id], artifacts[asset_id]
            metadata = artifact.metadata_json or {}
            storage = metadata.get("storage") or {}
            start = metadata.get("start_seconds")
            capture = metadata.get("capture") or {}
            if item["extent"] == "frame":
                start = float(capture["timestamp_ms"]) / 1000 if capture.get("timestamp_ms") is not None else (metadata.get("normalized_config") or {}).get("timestamp_seconds")
            item.update(content_type=storage.get("content_type") or "application/octet-stream", size_bytes=storage.get("size_bytes") or 0,
                duration_ms=metadata.get("duration_ms") or 0, url=artifact_content_url(str(metadata.get("playback_artifact_id") or asset_id)),
                tags=tags[asset_id], collections=collections[asset_id], stack_size=sizes.get(item["stack_id"], 0),
                parent_count=parent_counts.get(asset_id, 0), child_count=child_counts.get(asset_id, 0), start_seconds=start)
            result.append(item)
        return result

    def detail(self, artifact_id):
        with self.sessions() as db:
            self._require_media(db, [artifact_id])
            item = self._present(db, [artifact_id])[0]
            relations = db.scalars(select(ArtifactEdgeRecord).where(or_(ArtifactEdgeRecord.parent_artifact_id == artifact_id, ArtifactEdgeRecord.child_artifact_id == artifact_id)).order_by(ArtifactEdgeRecord.ordinal, ArtifactEdgeRecord.id)).all()
            related_ids = list(dict.fromkeys(edge.parent_artifact_id if edge.child_artifact_id == artifact_id else edge.child_artifact_id for edge in relations))
            # Metadata-only neighbors remain visible, but never enter the playable media library.
            neighbors = {row.id: row for row in db.scalars(select(ArtifactRecord).where(ArtifactRecord.id.in_(related_ids)))}
            media = {row["id"]: row for row in self._present(db, [key for key in related_ids if neighbors[key].type in MEDIA_TYPES])}
            related = []
            for edge in relations:
                direction = "source" if edge.child_artifact_id == artifact_id else "derived"
                key = edge.parent_artifact_id if direction == "source" else edge.child_artifact_id
                neighbor = neighbors[key]
                related.append({"direction": direction, "relation": edge.role, "asset": media.get(key) or {
                    "id": key, "type": neighbor.type, "title": (neighbor.metadata_json or {}).get("filename") or neighbor.type,
                    "url": None}})
            return {"asset": item, "related": related}

    def update(self, command: LibraryBatch):
        ids = list(dict.fromkeys(command.artifact_ids))
        changes = command.changes
        with self.sessions() as db:
            self._require_media(db, ids)
            for collection_id in (changes.add_collection_id, changes.remove_collection_id):
                if collection_id:
                    collection = db.get(AssetCollectionRecord, collection_id)
                    if not collection:
                        raise ArtifactNotFoundError("모음을 찾을 수 없습니다.")
                    if collection.filters_json is not None:
                        raise ArtifactValidationError("저장된 필터에는 자산을 직접 추가하거나 제거할 수 없습니다.")
            if changes.preferred:
                stacks = db.execute(select(AssetLibraryRecord.stack_id, func.count()).where(AssetLibraryRecord.artifact_id.in_(ids), AssetLibraryRecord.stack_id.is_not(None)).group_by(AssetLibraryRecord.stack_id)).all()
                if any(count > 1 for _, count in stacks):
                    raise ArtifactValidationError("같은 묶음에서는 대표를 하나만 선택해 주세요.")
                for stack_id, _ in stacks:
                    for other in db.scalars(select(AssetLibraryRecord).where(AssetLibraryRecord.stack_id == stack_id)):
                        other.preferred = False
            values = changes.model_dump(exclude_unset=True)
            for asset_id in ids:
                row = self._sidecar(db, asset_id)
                for field in ("title", "role", "extent", "preferred", "archived", "reviewed"):
                    if field in values:
                        setattr(row, field, values[field] or None if field == "title" else values[field])
                if changes.preferred or "role" in values or "extent" in values:
                    row.reviewed = True
                if changes.unstack:
                    row.stack_id = None
                if "tags" in values:
                    db.execute(delete(AssetTagRecord).where(AssetTagRecord.artifact_id == asset_id))
                existing = set(db.scalars(select(AssetTagRecord.tag).where(AssetTagRecord.artifact_id == asset_id)))
                if len(existing | set(changes.tags or []) | set(changes.add_tags)) > 30:
                    raise ArtifactValidationError("한 자산에는 태그를 30개까지 지정할 수 있습니다.")
                for tag in dict.fromkeys([*(changes.tags or []), *changes.add_tags]):
                    if tag not in existing:
                        db.add(AssetTagRecord(artifact_id=asset_id, tag=tag))
                if changes.add_collection_id and not db.get(AssetCollectionMemberRecord, (changes.add_collection_id, asset_id)):
                    db.add(AssetCollectionMemberRecord(collection_id=changes.add_collection_id, artifact_id=asset_id))
                if changes.remove_collection_id:
                    db.execute(delete(AssetCollectionMemberRecord).where(AssetCollectionMemberRecord.collection_id == changes.remove_collection_id, AssetCollectionMemberRecord.artifact_id == asset_id))
            db.commit()
            return {"items": self._present(db, ids)}

    def create_stack(self, command: StackCreate):
        ids = list(dict.fromkeys(command.artifact_ids))
        if len(ids) < 2:
            raise ArtifactValidationError("서로 다른 자산을 두 개 이상 선택해 주세요.")
        with self.sessions() as db:
            rows = self._require_media(db, ids)
            if len({"Video" if row.type == "FinalVideo" else row.type for row in rows}) > 1:
                raise ArtifactValidationError("같은 매체의 버전이나 후보끼리 묶어 주세요. 다른 매체는 모음으로 관리할 수 있습니다.")
            current = db.scalars(select(AssetLibraryRecord).where(AssetLibraryRecord.artifact_id.in_(ids))).all()
            if any(row.stack_id for row in current):
                raise ArtifactValidationError("이미 묶인 자산은 묶음에서 꺼낸 뒤 다시 묶어 주세요.")
            stack = AssetStackRecord(id=new_id("stack"), name=command.name, kind=command.kind)
            db.add(stack)
            db.flush()
            preferred = next((row.artifact_id for row in current if row.preferred), None)
            for asset_id in ids:
                row = self._sidecar(db, asset_id)
                row.stack_id = stack.id
                row.preferred = asset_id == preferred
            db.commit()
            return {"id": stack.id, "name": stack.name, "kind": stack.kind}

    def collections(self):
        with self.sessions() as db:
            counts = dict(db.execute(select(AssetCollectionMemberRecord.collection_id, func.count()).group_by(AssetCollectionMemberRecord.collection_id)).all())
            return [{"id": row.id, "name": row.name, "filters": row.filters_json, "count": counts.get(row.id, 0)}
                for row in db.scalars(select(AssetCollectionRecord).order_by(AssetCollectionRecord.name, AssetCollectionRecord.id))]

    def create_collection(self, command: CollectionCreate):
        with self.sessions() as db:
            row = AssetCollectionRecord(id=new_id("collection"), name=command.name,
                filters_json=command.filters.model_dump() if command.filters is not None else None)
            db.add(row)
            db.commit()
            return {"id": row.id, "name": row.name, "filters": row.filters_json, "count": 0}

    def delete_collection(self, collection_id):
        with self.sessions() as db:
            row = db.get(AssetCollectionRecord, collection_id)
            if not row:
                raise ArtifactNotFoundError("모음을 찾을 수 없습니다.")
            db.execute(delete(AssetCollectionMemberRecord).where(AssetCollectionMemberRecord.collection_id == collection_id))
            db.delete(row)
            db.commit()
