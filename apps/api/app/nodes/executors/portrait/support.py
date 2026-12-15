"""Port-aware artifact access shared by portrait executors."""

from __future__ import annotations

import re

from ...contracts import NodeArtifactWrite, NodeExecutionResult
from ...port_types import port_type_registry
from ..performance_transfer import _runtime_revision


class PortraitInputError(ValueError):
    retryable = False


class PortraitEngineError(RuntimeError):
    retryable = True


def intervals(text):
    if not text.strip():
        return []
    windows = []
    for part in text.split(","):
        match = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*", part)
        if not match:
            raise PortraitInputError(
                "시간은 초 단위로 입력하세요. 예시 14.93-20.53,80-83"
            )
        a, b = map(float, match.groups())
        if not 0 <= a < b <= 1800 or (windows and a < windows[-1][1]):
            raise PortraitInputError(
                "시간 구간은 0~1800초 안에서 겹치지 않게 순서대로 입력하세요."
            )
        windows.append((a, b))
    return windows


def sources(ctx, inputs):
    result = {}
    for index, port in enumerate(ctx.definition.ports.inputs):
        kind = port_type_registry.get(port.type).legacy_type
        handles = {port.key, "input-" + port.key, f"input-{kind}-{index}"}
        ids = []
        for item in inputs:
            if item.get("target_port") in handles:
                ids.extend(
                    item.get("artifact_ids")
                    or ([item["artifact_id"]] if item.get("artifact_id") else [])
                )
        if not ids and not port.required:
            continue
        if len(ids) != 1:
            raise PortraitInputError(f"Connect one {port.label} input")
        artifact = ctx.require_artifact_store().read(ids[0])
        if artifact.type != kind and not (
            kind == "Video" and artifact.type == "FinalVideo"
        ):
            raise PortraitInputError(f"{port.label} must be {kind}")
        if (
            kind in {"AvatarRig", "AvatarPerformance"}
            and artifact.schema_id != port.type
        ):
            raise PortraitInputError(f"Unexpected schema for {port.label}")
        result[port.key] = artifact
    return result


class PortraitExecutor:
    @staticmethod
    def runtime_revision(definition, config):
        return _runtime_revision(definition)

    def save(self, ctx, cfg, assets, data, mime, name, title, extra, preview=None):
        contract = ctx.definition.artifact_contract
        store = ctx.require_artifact_store()
        roles = {asset.id: key for key, asset in assets.items()}
        rev = self.runtime_revision(ctx.definition, cfg)
        details = dict(
            execution_mode=rev,
            executor_revision=ctx.definition.execution.revision,
            renderer_revision=rev,
            definition_digest=ctx.definition.definition_digest,
            source="node_executor_registry",
            immutable=True,
            model_alias=ctx.model_alias,
            request_hash=ctx.request_hash,
            experiment_id=ctx.experiment_id,
            normalized_config=cfg,
            **extra,
        )

        def create(kind, schema, role, content, mime_type, filename):
            return store.create(
                NodeArtifactWrite(
                    artifact_type=kind,
                    schema_id=schema,
                    content=content,
                    content_type=mime_type,
                    filename=filename,
                    metadata=dict(details, output_role=role, filename=filename),
                    input_artifact_ids=list(roles),
                    input_artifact_roles=roles,
                )
            )

        ref = create(
            contract.primary_type,
            contract.schema_id,
            contract.output_role,
            data,
            mime,
            name,
        )
        ids = [ref.id]
        if preview is not None:
            ref = create(
                "Image",
                "image.portrait_preview.v1",
                "portrait_preview",
                preview,
                "image/png",
                "portrait.png",
            )
            ids.append(ref.id)
            mime = "image/png"
        store.flush()
        if mime.startswith(("video/", "image/")):
            output = {
                "kind": mime.split("/")[0],
                "title": title,
                "url": store.content_url(ref.id),
                "mimeType": mime,
            }
        else:
            output = {"kind": "text", "title": title, "text": extra["summary"]}
        return NodeExecutionResult(
            output=output,
            output_artifact_ids=ids,
            provider_request_id="local_" + ctx.request_hash[:20],
            metadata=dict(
                details,
                artifact_type=contract.primary_type,
                schema_id=contract.schema_id,
                input_artifact_ids=list(roles),
                lineage_roles=roles,
                retryable=False,
            ),
        )
