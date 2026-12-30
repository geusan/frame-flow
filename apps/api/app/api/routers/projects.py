from typing import Annotated

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException

from ...contexts.artifacts.application import ArtifactApplication
from ...contexts.references.application import ReferenceApplication
from ...director import projects
from ...director.chat import Chat
from ...director.story import (
    ChangeRule,
    EditSettings,
    Learn,
    Produce,
    ProjectSettings,
    Replan,
    Revise,
)
from ..dependencies import get_artifact_application, get_reference_application

router = APIRouter(prefix="/projects", tags=["projects"])


def _call(fn, *args):
    try:
        return fn(*args)
    except projects.Conflict as exc:
        raise HTTPException(409, str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(404, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from exc


@router.get("")
def list_projects():
    return projects.list_projects()


@router.post("", status_code=201)
def create_project(payload: ProjectSettings):
    return _call(projects.create, payload)


@router.post("/chat", status_code=202)
def chat(
    payload: Chat,
    tasks: BackgroundTasks,
    references: Annotated[ReferenceApplication, Depends(get_reference_application)],
    artifacts: Annotated[ArtifactApplication, Depends(get_artifact_application)],
):
    key = payload.key()
    job_id, created = _call(projects.submit, key, "chat", payload)
    if created:
        tasks.add_task(projects.process, job_id, (references, artifacts))
    return {"project_id": key, "job_id": job_id}


@router.get("/{key}")
def detail(key: str):
    return _call(projects.detail, key)


@router.patch("/{key}")
def update_project(key: str, payload: EditSettings):
    return _call(projects.change, key, payload)


@router.patch("/{key}/rules/{rule_id}")
def change_rule(key: str, rule_id: str, payload: ChangeRule):
    return _call(projects.change, key, payload, rule_id)


@router.post("/{key}/jobs/{job_id}/release")
def release(key: str, job_id: str):
    return _call(projects.release, key, job_id)


def _queue(tasks, key, kind, order):
    job_id, created = _call(projects.submit, key, kind, order)
    if created:
        tasks.add_task(projects.process, job_id)
    return {"job_id": job_id}


@router.post("/{key}/learn", status_code=202)
def learn(key: str, payload: Learn, tasks: BackgroundTasks):
    return _queue(tasks, key, "learn", payload)


@router.post("/{key}/produce", status_code=202)
def produce(key: str, payload: Produce, tasks: BackgroundTasks):
    return _queue(tasks, key, "produce", payload)


@router.post("/{key}/revise", status_code=202)
def revise(key: str, payload: Revise, tasks: BackgroundTasks):
    return _queue(tasks, key, "revise", payload)


@router.post("/{key}/replan", status_code=202)
def replan(key: str, payload: Replan, tasks: BackgroundTasks):
    return _queue(tasks, key, "replan", payload)
