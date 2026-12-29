import json
from pathlib import Path

import pytest

from template_regions import prepare, regions

MANIFEST = (
    Path(__file__).resolve().parents[1] / "apps/api/app/nodes/definitions/image.text_region.v1.json"
)
DEFINITION = json.loads(MANIFEST.read_text()) | {"definition_digest": "snapshot"}
IMAGE = json.loads(MANIFEST.with_name("image.place_region.v1.json").read_text()) | {
    "definition_digest": "graphic"
}
DEFINITIONS = [DEFINITION, IMAGE]


@pytest.fixture
def draft():
    config = {k: v["default"] for k, v in DEFINITION["config_schema"]["properties"].items()}
    nodes = [
        dict(
            id=key,
            type_key="image.text_region",
            contract_version=1,
            definition_digest="snapshot",
            config=config | {"content": text},
        )
        for key, text in (("headline", "Title"), ("support", "0012"))
    ]
    return {
        "name": "Test",
        "revision": 4,
        "document": {
            "graph": {
                "nodes": nodes,
                "edges": [
                    dict(source=a, target=b)
                    for a, b in [("headline", "layers"), ("support", "layers"), ("layers", "short")]
                ],
            },
            "runtime": {"nodes": {k: {} for k in ("headline", "support", "layers", "short")}},
        },
        "draft_contract": {
            "inputs": [dict(key="number", default="0012"), dict(key="title", required=True)],
            "bindings": [
                dict(target=dict(node_id=k, path="/config/content"), value=dict(kind="input", key=v))
                for k, v in [("support", "number"), ("headline", "title")]
            ],
        },
    }


def test_outline_only_supported_on_version_two(draft):
    patch = {"headline": {"outline": 4}}
    with pytest.raises(ValueError, match="additionalProperties"):
        prepare(draft, DEFINITIONS, patch)
    definition = json.loads(MANIFEST.with_name("image.text_region.v2.json").read_text())
    node = draft["document"]["graph"]["nodes"][0]
    node.update(contract_version=2, definition_digest="outline")
    node["config"]["outline"] = 0
    changed, _ = prepare(draft, [*DEFINITIONS, definition | {"definition_digest": "outline"}], patch)
    assert changed == {"headline": ["outline"]}


def test_patch_uses_revision_and_only_invalidates_changed_branch(draft):
    patch = {"support": {"visible": False, "content": "000-432"}}
    changed, payload = prepare(draft, DEFINITIONS, patch)
    assert set(changed) == {"support"}
    assert payload["expected_revision"] == 4
    assert payload["document"]["runtime"]["nodes"] == {"headline": {}}
    assert payload["draft_contract"]["inputs"][0]["default"] == "000-432"
    assert draft["draft_contract"]["inputs"][0]["default"] == "0012"
    assert not prepare(payload | {"revision": 5}, DEFINITIONS, patch)[0]
    _, payload = prepare(draft, DEFINITIONS, {"headline": {"content": "New title"}})
    assert "default" not in payload["draft_contract"]["inputs"][1]


@pytest.mark.parametrize(
    "patch",
    [
        {"missing": {"visible": True}},
        {"support": {"content": 132}},
        {"support": {"center_y": 0}},
        {"support": {"font_size": 42.0}},
        {"support": {"visible": "no"}},
        {"support": {"content": ""}},
    ],
)
def test_invalid_patch(draft, patch):
    with pytest.raises(ValueError):
        prepare(draft, DEFINITIONS, patch)


def test_rejects_shared_and_template_bindings(draft):
    bindings = draft["draft_contract"]["bindings"]
    bindings[1]["value"] = {"kind": "template", "template": "{{number}}", "input_keys": ["number"]}
    for key in ("support", "headline"):
        with pytest.raises(ValueError):
            prepare(draft, DEFINITIONS, {key: {"content": "123"}})


def test_place_region_and_text_use_separate_contracts(draft):
    config = {k: v["default"] for k, v in IMAGE["config_schema"]["properties"].items()}
    g = draft["document"]["graph"]
    g["nodes"].append(
        dict(
            id="avatar",
            type_key=IMAGE["type_key"],
            contract_version=1,
            definition_digest="graphic",
            config=config,
        )
    )
    g["edges"].append(dict(source="avatar", target="layers"))
    draft["document"]["runtime"]["nodes"]["avatar"] = {}
    contract = draft["draft_contract"]
    contract["inputs"].append(dict(key="scale", default=100))
    contract["bindings"].append(
        dict(
            target=dict(node_id="avatar", path="/config/scale_percent"),
            value=dict(kind="input", key="scale"),
        )
    )
    patch = {"avatar": {"scale_percent": 60}, "support": {"center_y": 1543}}
    changes, payload = prepare(draft, DEFINITIONS, patch)
    assert set(changes) == set(patch)
    assert set(payload["document"]["runtime"]["nodes"]) == {"headline"}
    assert payload["draft_contract"]["inputs"][-1]["default"] == 60
    assert regions(payload["document"])["avatar"]["config"]["scale_percent"] == 60
    assert regions(payload["document"])["support"]["config"]["center_y"] == 1543
    with pytest.raises(ValueError):
        prepare(draft, DEFINITIONS, {"avatar": {"content": "text"}})
    with pytest.raises(ValueError):
        prepare(draft, DEFINITIONS, {"support": {"scale_percent": 80}})
    with pytest.raises(ValueError):
        prepare(draft, [DEFINITION], patch)
