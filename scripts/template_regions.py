"""List or patch named text and image regions in an editable Canvas draft."""

import argparse
import json
import sys
from copy import deepcopy
from urllib.parse import quote

import httpx
from jsonschema import Draft202012Validator


REGION_CONTRACTS = {("image.text_region", 1), ("image.text_region", 2), ("image.place_region", 1)}


def regions(document):
    return {
        n["id"]: n
        for n in document["graph"]["nodes"]
        if (n["type_key"], n["contract_version"]) in REGION_CONTRACTS
    }


def update_default(contract, region, field, value):
    bindings = contract.get("bindings", [])
    for binding in bindings:
        target = binding["target"]
        if (target["node_id"], target["path"]) != (region, "/config/" + field):
            continue
        expr = binding["value"]
        key = expr.get("key")
        if expr["kind"] != "input" or not key:
            raise ValueError(f"{region}.{field}에 연결된 템플릿을 먼저 확인하세요.")
        if any(
            other is not binding
            and (other["value"].get("key") == key or key in other["value"].get("input_keys", []))
            for other in bindings
        ):
            raise ValueError(f"다른 영역도 입력 {key}을 사용합니다. 별도 입력으로 분리하세요.")
        item = next((i for i in contract["inputs"] if i["key"] == key), None)
        if not item:
            raise ValueError(f"워크플로 입력 {key}을 찾을 수 없습니다.")
        # Required inputs cannot carry a workflow default. Edit the draft sample only.
        if not item.get("required"):
            item["default"] = value


def prepare(canvas, definitions, patch):
    if not isinstance(patch, dict):
        raise ValueError("영역 ID별 변경 내용을 JSON 객체로 입력하세요.")
    document = deepcopy(canvas["document"])
    contract = deepcopy(canvas["draft_contract"])
    nodes = regions(document)
    contracts = {(d["type_key"], d["contract_version"]): d for d in definitions}
    changes = {}
    for key, fields in patch.items():
        if key not in nodes or not isinstance(fields, dict):
            raise ValueError(f"영역과 변경 항목을 확인하세요. {key}")
        node = nodes[key]
        definition = contracts.get((node["type_key"], node["contract_version"]))
        if not definition or node["definition_digest"] != definition["definition_digest"]:
            raise ValueError(f"{key}의 노드 계약이 일치하지 않습니다.")
        schema = definition["config_schema"]
        validator = Draft202012Validator(schema)
        config = node["config"]
        new = config | fields
        error = next(validator.iter_errors(new), None)
        if error:
            raise ValueError(f"{key} {error.json_path} 항목의 {error.validator} 제약을 확인하세요.")
        if new["visible"] and "content" in new and not new["content"].strip():
            raise ValueError(f"{key}의 본문을 넣거나 표시를 끄세요.")
        for axis, size, limit in [("center_x", "width", 1080), ("center_y", "height", 1920)]:
            if size not in new:  # Image bounds depend on the connected source at execution time.
                continue
            start = new[axis] - new[size] // 2
            if start < 0 or start + new[size] > limit:
                raise ValueError(f"{key} 영역이 화면 밖에 있습니다.")
        for field, value in fields.items():
            if schema["properties"][field]["type"] == "integer" and type(value) is not int:
                raise ValueError(f"{key}.{field}에 정수를 입력하세요.")
            if config[field] != value:
                update_default(contract, key, field, value)
                changes.setdefault(key, []).append(field)
        node["config"] = new

    # Keep unrelated previews. The stored run and its artifacts remain immutable.
    stale = set(changes)
    pending = list(stale)
    while pending:
        source = pending.pop()
        for edge in document["graph"]["edges"]:
            if edge["source"] == source and edge["target"] not in stale:
                stale.add(edge["target"])
                pending.append(edge["target"])
    for key in stale:
        document["runtime"]["nodes"].pop(key, None)
    return changes, {
        "name": canvas["name"],
        "expected_revision": canvas["revision"],
        "document": document,
        "draft_contract": contract,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("canvas")
    parser.add_argument("--api", default="http://localhost:8000")
    parser.add_argument("--patch", help="영역별 JSON 또는 표준 입력을 읽는 -")
    parser.add_argument("--apply", action="store_true", help="초안에 저장")
    args = parser.parse_args()
    path = "/canvases/" + quote(args.canvas, safe="")
    with httpx.Client(base_url=args.api, timeout=30) as client:
        canvas = client.get(path).raise_for_status().json()
        if args.patch is None:
            for key, node in regions(canvas["document"]).items():
                print(key, node["ui"]["label"], ", ".join(node["config"]))
            return
        patch = json.loads(sys.stdin.read() if args.patch == "-" else args.patch)
        definitions = client.get("/node-definitions").raise_for_status().json()
        changes, payload = prepare(canvas, definitions, patch)
        if not changes:
            print("변경 사항 없음")
            return
        for key, fields in changes.items():
            print(key, ", ".join(fields))
        if args.apply:
            run = canvas.get("last_run")
            if run and run["status"] not in {"SUCCEEDED", "FAILED", "CANCELED"}:
                raise ValueError("실행이 끝난 뒤 초안을 변경하세요.")
            saved = client.put(path, json=payload).raise_for_status().json()
            print("초안 저장 완료", saved["revision"])
        else:
            print("변경 예정 항목만 확인했습니다. 저장하려면 --apply 옵션을 추가하세요.")


if __name__ == "__main__":
    try:
        main()
    except (ValueError, httpx.HTTPError) as exc:
        sys.exit(str(exc))
