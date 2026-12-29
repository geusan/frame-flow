#!/usr/bin/env python3
"""Select Frameflow outputs and organize local collections. Never sends to YouTube."""
import argparse
import hashlib
import json
import re
import sys
from urllib.parse import urlencode
from urllib.request import Request, urlopen

API = "http://localhost:8000"
WEB = "http://localhost:3000"
LIB = "asset-library"
PENDING, DONE, REVIEW = "업로드 대기", "업로드 완료", "수정 필요"


def require(ok, reason):
    if not ok:
        raise ValueError(reason)


def api(path, method="GET", body=None):
    data = None if body is None else json.dumps(body).encode()
    req = Request(f"{API}/{path}", data=data, method=method,
                  headers={"Content-Type": "application/json"})
    with urlopen(req, timeout=20) as response:
        return json.load(response)


def ident(value):
    require(isinstance(value, str) and re.fullmatch(r"[\w-]+", value), "ID를 확인하세요.")
    return value


def one(rows, what):
    require(len(rows) == 1, f"{what} {len(rows)}건. 한 건이어야 자동 선택할 수 있습니다.")
    return rows[0]


def find(channel, query):
    def matches(row):
        name = row["name"].casefold()
        return channel.casefold() in name and query.casefold() in name

    return {
        "workflows": [{k: w.get(k) for k in ("id", "name", "status", "draft_canvas_id",
                                              "current_version_number")}
                      for w in api("workflows") if matches(w)],
        "canvases": [{k: c.get(k) for k in ("id", "name", "revision", "last_run")}
                     for c in api("canvases") if matches(c)],
    }


def verify_draft(canvas, run, node_id, artifact_id):
    graph = run["graph"]
    require((canvas.get("last_run") or {}).get("id") == run["id"],
            "이 초안의 최신 실행이 아닙니다. 과거 결과는 직접 검수하세요.")
    doc = canvas["document"]
    draft = doc["graph"]
    elements = {e["id"] for e in draft.get("elements", [])}
    saved = {n["id"]: (n["type_key"], n["contract_version"], n["definition_digest"],
                       n["config"], n.get("execution", {}).get("model_alias"),
                       n.get("execution", {}).get("provider")) for n in draft["nodes"]}
    ran = {n["id"]: tuple(n["data"].get(k) for k in (
        "key", "contractVersion", "definitionDigest", "config", "model", "provider"))
        for n in graph["nodes"] if n["id"] not in elements or n["data"].get("executable") is not False}
    edges = {e["id"]: (e["source"], e["target"], e.get("source_port"), e.get("target_port"),
                       (e.get("ui") or {}).get("input_order")) for e in draft["edges"]}
    links = {e["id"]: (e["source"], e["target"], e.get("sourceHandle"), e.get("targetHandle"),
                       e.get("input_order")) for e in graph["edges"]}
    require(saved == ran and edges == links, "초안 설정이나 연결이 실행 기록과 달라졌습니다.")
    for node in graph["nodes"]:
        data = node["data"]
        if data.get("key") == "asset.select":
            source_id = data["config"].get("artifact_id")
            require(source_id and data.get("outputArtifactIds") == [source_id],
                    "입력으로 지정한 파일과 실행에서 사용한 파일이 다릅니다.")
    if canvas["revision"] != graph.get("canvas_revision"):
        runtime = doc.get("runtime", {}).get("nodes", {}).get(node_id, {})
        require(runtime.get("status") == "SUCCEEDED" and not runtime.get("outputEdited")
                and runtime.get("outputArtifactIds") == [artifact_id],
                "수정된 초안의 출력과 실행 기록을 대조할 수 없습니다.")


def select(args):
    if args.asset:
        return ident(args.asset), {"selection": "직접 지정 · 최종본 여부 별도 확인"}
    canvas = None
    if args.canvas:
        canvas = api(f"canvases/{ident(args.canvas)}")
        run_id = (canvas.get("last_run") or {}).get("id")
        require(run_id, "아직 실행하지 않은 캔버스입니다.")
    else:
        run_id = args.run
    run = api(f"canvas-runs/{ident(run_id)}")
    require(run["id"] == run_id and run["status"] == "SUCCEEDED"
            and not run["graph"].get("target_node_id"), "성공한 전체 실행만 자동 선택합니다.")
    if run["source_type"] == "WORKFLOW_VERSION":
        versions = api(f"workflows/{ident(run['workflow_definition_id'])}/versions")
        version = one([v for v in versions if v["id"] == run["workflow_version_id"]], "실행 버전")
        outputs = version["output_schema"]["outputs"]
    else:
        require(run["source_type"] == "CANVAS_DRAFT", "지원하지 않는 실행 출처입니다.")
        canvas = canvas or api(f"canvases/{ident(run['canvas_id'])}")
        require(canvas["id"] == run["canvas_id"], "실행과 캔버스가 다릅니다.")
        outputs = (canvas.get("draft_contract") or {}).get("outputs", [])
    primary = one([o for o in outputs if o.get("primary") is True], "기본 출력")
    require(primary.get("port_type") == "media.video.v1" and primary.get("port_key"),
            "기본 출력이 영상 포트가 아닙니다.")
    node_id = primary["node_id"]
    result = one([n for n in run["node_runs"] if n["canvas_node_id"] == node_id], "출력 노드")
    require(result["status"] == "SUCCEEDED", "출력 노드가 성공하지 않았습니다.")
    aid = ident(one(result["output_artifact_ids"], "출력 파일"))
    proof = {"run": run_id, "node": node_id, "port": primary["port_key"],
             "output": primary.get("label"), "workflow_version": run.get("workflow_version_id")}
    if run["source_type"] == "CANVAS_DRAFT":
        verify_draft(canvas, run, node_id, aid)
        proof.update(canvas=canvas["name"], run_revision=run["graph"].get("canvas_revision"),
                     saved_revision=canvas["revision"])
    return aid, proof


def media(aid):
    obj = api(f"artifacts/{ident(aid)}")
    require(obj["id"] == aid and obj.get("sha256"), "파일의 동일성을 확인하지 못했습니다.")
    return obj


def summary(asset):
    return {k: asset.get(k) for k in ("id", "title", "duration_ms", "archived")}


def list_members(collection_id):
    for view in ("all", "archived"):
        offset = 0
        while True:
            params = urlencode(dict(collection_id=collection_id, types="Video,FinalVideo",
                                    view=view, grouped="false", offset=offset, limit=100))
            page = api(f"{LIB}/page?{params}")
            yield from page["items"]
            if not page["has_more"]:
                break
            require(page["items"], "폴더 조회가 불완전합니다.")
            offset += len(page["items"])


class Library:
    def __init__(self, channel):
        require(channel and len(channel) <= 110, "채널명을 확인하세요.")
        self.channel = channel
        self.prefix = "yt:" + hashlib.sha256(channel.encode()).hexdigest()[:12] + ":"
        self.folders = self.lookup()

    def folder_name(self, status):
        return f"{self.channel} · {status}"

    def lookup(self):
        folders = {}
        records = api(f"{LIB}/collections")
        for status in (PENDING, DONE, REVIEW):
            matches = [c for c in records if c["name"] == self.folder_name(status)]
            if matches:
                folder = one(matches, self.folder_name(status))
                require(folder["filters"] is None, f"{folder['name']}은 자동 모음입니다.")
                folders[status] = folder["id"]
        return folders

    def members(self, status):
        return list_members(self.folders[status]) if status in self.folders else ()

    def states(self, asset):
        ids = {c["id"] for c in asset["collections"]}
        return [s for s, cid in self.folders.items() if cid in ids]

    def receipts(self, asset):
        return [tag[len(self.prefix):] for tag in asset["tags"] if tag.startswith(self.prefix)]

    def check(self, aid, proof):
        asset = api(f"{LIB}/items/{aid}")["asset"]
        obj = media(aid)
        meta = obj["metadata"]
        storage = meta.get("storage") or {}
        require(asset["id"] == aid and not asset["archived"] and obj["type"] in ("Video", "FinalVideo")
                and (storage.get("content_type") or "").startswith("video/")
                and (storage.get("size_bytes") or 0) > 0 and not meta.get("source_url")
                and meta.get("source") not in ("canvas_url_import", "reference_account_ingest")
                and meta.get("allow_direct_asset_use") is not False,
                "보관된 영상 또는 직접 업로드할 수 없는 파일입니다.")
        copies = []
        for state in (DONE, PENDING, REVIEW):
            for item in self.members(state):
                if item["id"] != aid and media(item["id"])["sha256"] == obj["sha256"]:
                    copies.append({"folder": state, **summary(item)})
        states, receipts = self.states(asset), self.receipts(asset)
        return {**summary(asset), **proof, "channel": self.channel, "folders": states,
                "recorded_video_ids": receipts, "same_files": copies,
                "local_block": bool(copies or receipts or DONE in states or REVIEW in states),
                "youtube_check": "미확인", "upload_form": f"{WEB}/youtube?asset={aid}",
                "width": meta.get("width"), "height": meta.get("height"),
                "has_audio": meta.get("has_audio"),
                "speed": (meta.get("normalized_config") or {}).get("speed_multiplier")}

    def update(self, report, args):
        aid = report["id"]
        dest = DONE if args.command == "complete" else PENDING
        states = report["folders"]
        changes = {}
        if dest == DONE:
            vid = args.video_id
            require(re.fullmatch(r"[A-Za-z0-9_-]{11}", vid), "YouTube 영상 ID를 확인하세요.")
            if states == [DONE] and report["recorded_video_ids"] == [vid]:
                return "이미 완료"
            require(states == [PENDING] and not report["local_block"], "대기 영상과 게시 이력을 확인하세요.")
            for item in self.members(DONE):
                require(vid not in self.receipts(item), "다른 영상에 이미 기록된 YouTube ID입니다.")
            changes.update(remove_collection_id=self.folders[PENDING], add_tags=[self.prefix + vid])
        else:
            require(not report["local_block"], "같은 파일, 완료 이력 또는 수정 필요 분류를 확인하세요.")
            if PENDING in states:
                return "이미 대기"
        if not args.apply:
            return f"미리보기 · {self.folder_name(dest)}"
        require(args.expect == aid, "검토한 파일 ID와 --expect가 일치해야 합니다.")
        if dest not in self.folders:
            created = api(f"{LIB}/collections", "POST", {"name": self.folder_name(dest)})
            self.folders = self.lookup()
            require(self.folders.get(dest) == created["id"], "생성한 폴더를 다시 확인하세요.")
        changes["add_collection_id"] = self.folders[dest]
        api(f"{LIB}/items", "PATCH", {"artifact_ids": [aid], "changes": changes})
        updated = api(f"{LIB}/items/{aid}")["asset"]
        require(self.states(updated) == [dest] and
                (dest != DONE or self.receipts(updated) == [vid]), "폴더 반영 결과를 다시 확인하세요.")
        report.update(folders=self.states(updated), recorded_video_ids=self.receipts(updated),
                      local_block=dest == DONE)
        return f"분류 확인 · {self.folder_name(dest)}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--channel", required=True, type=str.strip)
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser("find").add_argument("query", nargs="?", default="")
    commands.add_parser("queue")
    for name in ("check", "stage", "complete"):
        sub = commands.add_parser(name)
        src = sub.add_mutually_exclusive_group(required=True)
        src.add_argument("--asset")
        if name != "complete":
            src.add_argument("--canvas")
            src.add_argument("--run")
        else:
            sub.add_argument("--video-id", required=True)
        if name != "check":
            sub.add_argument("--apply", action="store_true", help="로컬 모음 변경")
            sub.add_argument("--expect", help="사전에 검토한 전체 파일 ID")
    args = parser.parse_args()
    if args.command == "find":
        return find(args.channel, args.query)
    library = Library(args.channel)
    if args.command == "queue":
        return {"folder": library.folder_name(PENDING), "exists": PENDING in library.folders,
                "items": [summary(item) for item in library.members(PENDING) if not item["archived"]]}
    report = library.check(*select(args))
    if args.command != "check":
        report["action"] = library.update(report, args)
    return report


if __name__ == "__main__":
    try:
        print(json.dumps(main(), ensure_ascii=False, indent=2))
    except (OSError, KeyError, TypeError, ValueError) as exc:
        sys.exit(f"중단 · {exc}")
