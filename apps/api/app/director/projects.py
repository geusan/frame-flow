"""Project memory, provenance, and the authoring queue. Render state always belongs to CanvasRun."""

import asyncio
from datetime import UTC, timedelta

from sqlalchemy import func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import load_only, selectinload

from ..billing import request_cost_scope, run_cost_owner, summarize_receipts
from ..database import (
    ArtifactRecord,
    CanvasNodeRunRecord,
    CanvasRunRecord,
    DirectorJob,
    DirectorProject,
    ProviderCostRecord,
    SessionLocal,
)
from ..domain import NodeStatus, utc_now
from ..model_catalog import execution_model
from ..service import new_id
from ..workflow_runtime_service import start_published_workflow_run
from . import intelligence
from .chat import Chat, ChatProduction, conversation, import_links
from .story import (
    DirectionError,
    Episode,
    Learn,
    Produce,
    Replan,
    Revise,
    Slate,
    changed_settings,
    format_prompt,
    revise,
    validate_slate,
)
from .workflows import edit_template, template_version


class Conflict(DirectionError):
    pass


def _project(db, key):
    project = db.get(DirectorProject, key)
    if not project:
        raise LookupError("프로젝트를 찾을 수 없습니다.")
    return project


def _models(db, alias):
    row = execution_model(db, alias)
    if not row or row.provider_key != "openai" or row.modality not in {"text", "chat"}:
        raise DirectionError("사용 가능한 OpenAI 텍스트 모델을 선택하세요.")
    return row.exact_model_id


def _header(row):
    return {
        "id": row.id,
        "name": row.name,
        "revision": row.revision,
        "workflow_id": row.workflow_id,
        "active_job_id": row.active_job_id,
        "model_alias": row.model_alias,
        "prompt": row.prompt,
    }


def create(settings):
    with SessionLocal() as db:
        _models(db, settings.model_alias)
        project = DirectorProject(id=new_id("project"), **settings.model_dump())
        db.add(project)
        db.commit()
        return _header(project)


def list_projects():
    with SessionLocal() as db:
        latest = (
            select(func.max(DirectorJob.created_at))
            .where(DirectorJob.project_id == DirectorProject.id)
            .scalar_subquery()
        )
        updated = func.coalesce(latest, DirectorProject.created_at)
        rows = db.execute(select(DirectorProject, updated).order_by(updated.desc()))
        return [{**_header(p), "last_activity": date} for p, date in rows]


def _claim(db, key, revision, job_id=None):
    matched = db.execute(
        update(DirectorProject)
        .where(
            DirectorProject.id == key,
            DirectorProject.revision == revision,
            DirectorProject.active_job_id.is_(None),
        )
        .values(active_job_id=job_id, revision=revision if job_id else revision + 1)
    )
    if matched.rowcount != 1:
        raise Conflict("제작 중이거나 프로젝트가 변경됐습니다. 새로고침해 주세요.")


def change(key, settings, rule_id=None):
    with SessionLocal() as db:
        project = _project(db, key)
        _claim(db, key, settings.revision)
        if rule_id:
            if not any(r["id"] == rule_id for r in project.rules):
                raise LookupError("규칙을 찾을 수 없습니다.")
            project.rules = [
                dict(r, state=settings.state) if r["id"] == rule_id else r
                for r in project.rules
            ]
        else:
            _models(db, settings.model_alias)
            project.name, project.model_alias, project.prompt = (
                settings.name,
                settings.model_alias,
                settings.prompt,
            )
        db.commit()
        return _header(project)


def _jobs(db, key):
    return db.scalars(
        select(DirectorJob)
        .where(DirectorJob.project_id == key)
        .order_by(DirectorJob.created_at.desc())
    ).all()


def _output(run):
    return next(
        (
            n.output_artifact_ids[0]
            for n in run.node_runs
            if n.canvas_node_id == "final"
            and n.output_artifact_ids
            and run.status == NodeStatus.SUCCEEDED
        ),
        None,
    )


def _active_rules(db, project):
    # A submitted correction only becomes evidence once its render succeeds.
    evidence = {r["revised_run"] for r in project.rules if r["state"] != "ignored"}
    succeeded = set(
        db.scalars(
            select(CanvasRunRecord.id).where(
                CanvasRunRecord.id.in_(evidence),
                CanvasRunRecord.status == NodeStatus.SUCCEEDED,
            )
        )
    )
    active = [
        r
        for r in project.rules
        if r["revised_run"] in succeeded and r["state"] != "ignored"
    ]
    # A confirmation can supersede earlier decisions, while retaining all original citations.
    replaced = {
        key for r in active if r["state"] == "confirmed" for key in r["replaces"]
    }
    return [r for r in active if r["id"] not in replaced]


def _episode(item, run):
    error = next((node.error for node in run.node_runs if node.error), None)
    return {
        **item,
        "status": run.status,
        "progress": run.progress,
        "artifact_id": _output(run),
        "error": error,
    }


def _stale(row):
    return row.state == "planning" and utc_now() - row.updated_at.replace(
        tzinfo=UTC
    ) > timedelta(minutes=45)


def detail(key):
    with SessionLocal() as db:
        project = _project(db, key)
        jobs = _jobs(db, key)
        run_ids = [e["run_id"] for job in jobs for e in job.episodes]
        runs = {
            r.id: r
            for r in db.scalars(
                select(CanvasRunRecord)
                .options(
                    load_only(CanvasRunRecord.status, CanvasRunRecord.progress),
                    selectinload(CanvasRunRecord.node_runs).load_only(
                        CanvasNodeRunRecord.canvas_node_id,
                        CanvasNodeRunRecord.output_artifact_ids,
                        CanvasNodeRunRecord.error,
                    ),
                )
                .where(CanvasRunRecord.id.in_(run_ids))
            )
        }
        costs = {}
        for receipt in db.scalars(
            select(ProviderCostRecord).where(
                ProviderCostRecord.run_id.in_([j.id for j in jobs])
            )
        ):
            costs.setdefault(receipt.run_id, []).append(receipt)
        active = _active_rules(db, project)
        return {
            **_header(project),
            "references": project.references,
            "rules": [dict(r, active=r in active) for r in project.rules],
            "format_prompt": format_prompt(project.prompt, active),
            "jobs": [
                {
                    "id": j.id,
                    "kind": j.kind,
                    "state": j.state,
                    "summary": j.summary,
                    "created_at": j.created_at,
                    "stale": _stale(j),
                    "order": j.order,
                    "snapshot": j.snapshot,
                    "cost": summarize_receipts(costs.get(j.id, [])),
                    "episodes": [
                        _episode(item, runs[item["run_id"]]) for item in j.episodes
                    ],
                }
                for j in jobs
            ],
        }


def release(key, job_id):
    with SessionLocal() as db:
        project = _project(db, key)
        job = db.get(DirectorJob, job_id)
        if not job or project.active_job_id != job_id or not _stale(job):
            raise Conflict("중단된 기획만 해제할 수 있습니다.")
        project.active_job_id = None
        job.state, job.summary = (
            "failed",
            "기획 중단. 중복 과금을 막기 위해 자동 재시도하지 않았습니다.",
        )
        db.commit()


def _reference(db, key):
    proxy = db.scalar(
        select(ArtifactRecord).where(
            ArtifactRecord.type == "ProxyVideo",
            ArtifactRecord.metadata_json["reference_id"].as_string() == key,
        )
    )
    if not proxy:
        raise DirectionError("분석 가능한 레퍼런스가 없습니다.")
    return proxy


def _source(db, key):
    asset = db.get(ArtifactRecord, key)
    if not asset or asset.type != "Video":
        raise DirectionError(
            "소재는 영상 라이브러리의 Video 파일만 사용할 수 있습니다."
        )
    meta = asset.metadata_json
    if (
        meta.get("reference_id")
        or meta.get("access_scope") == "reference-analyzer-only"
        or meta.get("rights_basis") == "analysis_only"
        or meta.get("allow_direct_asset_use") is False
        or meta.get("allow_generation_input") is False
        or meta.get("analysis_only")
    ):
        raise DirectionError("분석용 레퍼런스는 제작 소재로 사용할 수 없습니다.")
    return asset


def _media(db, key, order):
    if isinstance(order, Learn):
        return [
            ("reference", _reference(db, ref), None) for ref in order.references
        ], None
    if isinstance(order, Produce):
        clips = [_source(db, aid) for aid in order.materials]
        if len({a.sha256 for a in clips}) != len(clips):
            raise DirectionError("중복된 영상은 한 번만 선택하세요.")
        return [("material", clip, None) for clip in clips], None
    previous = next(
        (e for j in _jobs(db, key) for e in j.episodes if e["run_id"] == order.run_id),
        None,
    )
    if not previous:
        raise LookupError("프로젝트에 해당 영상이 없습니다.")
    output = _output(db.get(CanvasRunRecord, order.run_id))
    if not output:
        raise DirectionError("완성된 영상에만 구간 피드백을 남길 수 있습니다.")
    if (
        not 0
        <= order.start_ms
        < order.end_ms
        <= Episode.model_validate(previous["plan"]).duration
    ):
        raise DirectionError("수정 구간이 영상 범위를 벗어납니다.")
    sources = [_source(db, aid) for aid in previous["materials"]]
    if isinstance(order, Replan):
        return [("material", source, None) for source in sources], previous
    if order.font_id:
        font = db.get(ArtifactRecord, order.font_id)
        if not font or font.type != "Font" or font.schema_id != "font.face.v1":
            raise DirectionError("등록된 글꼴을 선택하세요.")
    media = [("edit", db.get(ArtifactRecord, output), (order.start_ms, order.end_ms))]
    if order.reference:
        media.append(("reference", _reference(db, order.reference), None))
    return media, previous


ORDERS = {
    "chat": Chat,
    "learn": Learn,
    "produce": Produce,
    "revise": Revise,
    "replan": Replan,
}


def submit(key, kind, order):
    with SessionLocal() as db:
        if isinstance(order, Chat) and not order.project_id:
            project = db.get(DirectorProject, key)
            if not project:
                project = DirectorProject(
                    id=key,
                    name=" ".join(order.message().split())[:52] or "새 영상 프로젝트",
                    prompt="",
                    model_alias=order.model_alias or "openai.text.quality",
                )
                db.add(project)
                try:
                    db.flush()
                except IntegrityError:
                    # The same initial request may have committed on another worker.
                    db.rollback()
                    project = _project(db, key)
        else:
            project = _project(db, key)
        previous = db.scalar(
            select(DirectorJob).where(
                DirectorJob.project_id == key,
                DirectorJob.request_id == order.request_id,
            )
        )
        if previous:
            if previous.kind != kind or previous.order != order.model_dump():
                raise Conflict("같은 요청 번호로 다른 내용을 제출할 수 없습니다.")
            return previous.id, False
        if isinstance(order, Chat):
            for aid in order.materials:
                _source(db, aid)
        else:
            _media(db, key, order)
        model = _models(db, project.model_alias)
        job_id = new_id("edit")
        _claim(db, key, order.revision, job_id)
        active = _active_rules(db, project)
        snapshot = {
            "revision": order.revision,
            "model": model,
            "model_alias": project.model_alias,
            "format_prompt": format_prompt(project.prompt, active),
            "base_prompt": project.prompt,
            "references": project.references,
            "rules": active,
            "director_version": 1,
        }
        db.add(
            DirectorJob(
                id=job_id,
                project_id=key,
                kind=kind,
                request_id=order.request_id,
                order=order.model_dump(),
                snapshot=snapshot,
                state="planning",
                summary="분석 대기",
            )
        )
        db.commit()
        return job_id, True


def _report(job_id, text):
    with SessionLocal() as db:
        result = db.execute(
            update(DirectorJob)
            .where(DirectorJob.id == job_id, DirectorJob.state == "planning")
            .values(summary=text, updated_at=utc_now())
        )
        if result.rowcount != 1:
            raise Conflict("이미 중단된 작업입니다.")
        db.commit()


def _plan(job_id, importers):
    with SessionLocal() as db:
        job = db.get(DirectorJob, job_id)
        order = ORDERS[job.kind].model_validate(job.order)
        db.expunge(job)
    kind = job.kind
    if isinstance(order, Chat):
        sources, refs = import_links(
            order, *importers, lambda msg: _report(job_id, msg)
        )
        if sources:
            kind = "chat_produce"
    with SessionLocal() as db:
        if isinstance(order, Chat):
            media = []
            if sources:
                media, _ = _media(
                    db,
                    job.project_id,
                    Produce(
                        materials=sources,
                        request_id=order.request_id,
                        revision=order.revision,
                    ),
                )
            media.extend(("reference", _reference(db, ref), None) for ref in refs)
            previous = {"materials": sources, "references": refs}
        else:
            media, previous = _media(db, job.project_id, order)
        examples = [
            {"role": r["role"], "changes": r["changes"], "id": r["id"]}
            for r in job.snapshot["rules"]
        ]
        context = {"format": job.snapshot["format_prompt"], "examples": examples}
        if isinstance(order, Learn):
            # Keep reversible project rules out of the durable base format.
            context = {"format": job.snapshot["base_prompt"]}
        if isinstance(order, Produce):
            context.update(limit=order.limit, brief=order.brief)
        if isinstance(order, Chat):
            context = {
                "format": job.snapshot["base_prompt"],
                "conversation": conversation(_jobs(db, job.project_id)),
                "message": order.message(),
            }
            if sources:
                context.update(
                    limit=order.limit,
                    brief=order.message(),
                    material_count=len(sources),
                    feedback_rules=format_prompt("", job.snapshot["rules"]),
                    examples=examples,
                )
        elif previous:
            context.update(
                episode=previous["plan"],
                feedback=order.feedback,
                range_ms=[order.start_ms, order.end_ms],
            )
        db.expunge_all()
    with request_cost_scope(), run_cost_owner(job.id, job.id):
        decision, durations, response = intelligence.decide(
            kind,
            job.snapshot["model"],
            context,
            media,
            lambda msg: _report(job_id, msg),
        )
    _report(job_id, "기획 검증")
    return order, decision, previous, durations, response


def _edition(episode, materials, rules):
    """Later matching edits win within a priority. Confirmed rules always come last."""
    fonts = []
    ranked = sorted(rules, key=lambda r: r["state"] == "confirmed")
    for scene in episode.scenes:
        font, overrides = "", {}
        for rule in ranked:
            if rule["id"] in scene.rules:
                overrides.update(rule["changes"])
                font = rule["font_id"] or font
        scene.look = scene.look.model_copy(update=overrides)
        fonts.append(font)
    return episode, materials, fonts


def _apply(project, job, order, decision, previous, durations):
    rules = job.snapshot["rules"]
    if isinstance(order, Chat):
        materials = previous["materials"]
        episodes = decision.episodes if isinstance(decision, ChatProduction) else []
        validate_slate(
            Slate(episodes=episodes, summary=decision.reply[:800]),
            durations[: len(materials)],
            order.limit,
            rules,
        )
        if not order.project_id:
            project.name = decision.title
        project.prompt = decision.prompt
        project.references = list(
            dict.fromkeys([*project.references, *previous["references"]])
        )
        project.revision += 1
        job.snapshot = {
            **job.snapshot,
            "chat_inputs": previous,
            "result_prompt": decision.prompt,
        }
        job.summary = decision.reply
        return [_edition(episode, materials, rules) for episode in episodes], None
    if isinstance(order, Learn):
        project.references = list(
            dict.fromkeys([*project.references, *order.references])
        )
        project.prompt = decision.prompt
        project.revision += 1
        job.summary = decision.prompt
        return [], None
    if isinstance(order, Produce):
        validate_slate(decision, durations, order.limit, rules)
        job.summary = decision.summary
        return [
            _edition(episode, order.materials, rules) for episode in decision.episodes
        ], None

    original = Episode.model_validate(previous["plan"])
    replaces = [key for key in decision.replaces if any(r["id"] == key for r in rules)]
    if isinstance(order, Replan):
        episode = decision.episode
        for scene in episode.scenes:
            scene.rules = [key for key in scene.rules if key not in replaces]
        validate_slate(
            Slate(episodes=[episode], summary=decision.summary), durations, 1, rules
        )
        episode, _, fonts = _edition(episode, previous["materials"], rules)
        job.summary = decision.summary
        changes = {}
    else:
        episode, fonts = revise(original, previous["fonts"], order, decision)
        changes = changed_settings(original, order, decision)
        job.summary = decision.rule
    rule = None
    if order.remember:
        rule = {
            "changes": changes,
            "id": new_id("rule"),
            "state": "candidate",
            "job_id": job.id,
            "source_run": order.run_id,
            "start_ms": order.start_ms,
            "end_ms": order.end_ms,
            "feedback": order.feedback,
            "reference": order.reference if isinstance(order, Revise) else None,
            "font_id": order.font_id if isinstance(order, Revise) else None,
            "role": decision.role,
            "condition": decision.condition,
            "rule": decision.rule,
            "replaces": replaces,
        }
    return [(episode, previous["materials"], fonts)], rule


async def process(job_id, importers=None):
    """Never automatically resubmit an ambiguous paid call. Keep any runs already scheduled."""
    try:
        order, decision, previous, durations, response = await asyncio.to_thread(
            _plan, job_id, importers
        )
        with SessionLocal() as db:
            job = db.get(DirectorJob, job_id)
            project = _project(db, job.project_id)
            if project.active_job_id != job_id:
                return
            job.snapshot = {
                **job.snapshot,
                "response_id": response,
                "durations_ms": durations,
            }
            editions, rule = _apply(project, job, order, decision, previous, durations)
            db.commit()
            for episode, materials, fonts in editions:
                spec, values = edit_template(project.name, episode, materials, fonts)
                version = template_version(db, project, spec)
                run = await start_published_workflow_run(
                    db,
                    workflow_id=project.workflow_id,
                    version_number=version.version_number,
                    inputs=values,
                    actor_id="project-director",
                )
                job.episodes = [
                    *job.episodes,
                    {
                        "plan": episode.model_dump(),
                        "materials": materials,
                        "fonts": fonts,
                        "run_id": run.id,
                        "version": version.version_number,
                    },
                ]
                if rule:
                    project.rules = [*project.rules, dict(rule, revised_run=run.id)]
                    project.revision += 1
                db.commit()
            project.active_job_id = None
            job.state = "ready"
            db.commit()
    except Exception as exc:  # noqa: BLE001 - isolate background failures and redact provider content
        with SessionLocal() as db:
            job = db.get(DirectorJob, job_id)
            project = _project(db, job.project_id)
            if project.active_job_id == job_id:
                project.active_job_id = None
                job.state = "failed"
                job.summary = (
                    str(exc)
                    if isinstance(exc, DirectionError)
                    else f"{job.summary[:36]} 단계 실패 ({type(exc).__name__}). 모델과 입력 영상, 실행 환경을 확인하세요."
                )
                db.commit()
