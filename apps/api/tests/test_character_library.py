from types import SimpleNamespace

from app.database import ArtifactRecord, SessionLocal


def make_character(client, name):
    response = client.post("/experiments", json={
        "canvas_id": "character_library", "node_id": name, "node_key": "character.generate",
        "prompt": f"{name} outdoors", "model_alias": "image.fast", "inputs": [],
        "parameters": {"character_name": name, "shot_count": 6, "aspect_ratio": "9:16"},
    })
    assert response.status_code == 201
    return response.json()["output_artifact_ids"][0]


def test_library_edits_do_not_mutate_artifacts_or_allow_nested_looks(client):
    base, look, other = [make_character(client, name) for name in ("original", "pink", "other")]
    def get_look():
        return next(item for item in client.get("/characters").json() if item["id"] == look)

    before = get_look()
    photos = [item["artifact_id"] for item in before["images"]]
    with SessionLocal() as db:
        metadata = db.get(ArtifactRecord, look).metadata_json
    def update(key=look, **patch):
        return client.patch(f"/characters/{key}/library", json=patch)

    assert update(cover_id=photos[1], pinned_ids=photos[2:4]).status_code == 200
    assert update(parent_id=base, look_name=" Indoor ").status_code == 200
    result = get_look()
    assert result["library"] == {"parent_id": base, "cover_id": photos[1], "pinned_ids": photos[2:4], "look_name": "Indoor",
                                 "profile": {}, "look_description": ""}
    assert photos[1] in result["cover_url"]
    assert result["images"] == before["images"]
    assert update(parent_id=look).status_code == 409
    assert update(base, parent_id=look).status_code == 409
    assert update(base, parent_id=other).status_code == 409
    assert update(other, parent_id=look).status_code == 409
    assert update(parent_id=photos[1]).status_code == 404
    assert update(cover_id=base).status_code == 422
    assert update(pinned_ids=[photos[0]] * 2).status_code == 422
    assert update(pinned_ids=photos[:3]).status_code == 422
    assert update(cover_id=photos[2]).json()["pinned_ids"] == photos[3:4]
    assert update(parent_id=None).json()["parent_id"] is None
    with SessionLocal() as db:
        assert db.get(ArtifactRecord, look).metadata_json == metadata


def test_profile_is_editable_independently_of_look_and_generation_history(client):
    base, look = [make_character(client, name) for name in ("base", "jacket")]
    with SessionLocal() as db:
        original = db.get(ArtifactRecord, base).metadata_json

    def patch(key=base, **data):
        return client.patch(f"/characters/{key}/library", json=data)

    profile = {"height_cm": 169.5, "weight_kg": 54, "underbust_cm": 72.5, "face": " 둥근 턱 ", "features": "오른쪽 눈 아래 점",
               "generation_notes": "전신", "review_notes": "좌우 위치 확인"}
    response = patch(profile=profile)
    assert response.status_code == 200
    profile["face"] = "둥근 턱"
    assert response.json()["profile"] == profile
    for invalid in ({"height_cm": 0}, {"hip_cm": -1}, {"chest_cm": True}, {"waist_cm": "unknown"},
                    {"weight_kg": 10000}, {"underbust_cm": 0}, {"underbust_cm": True}, {"build": "a" * 501}, {"unsupported": True}):
        assert patch(profile=invalid).status_code == 422
    assert patch(look_description="x" * 801).status_code == 422
    assert patch(look, parent_id=base, look_description="  노란 재킷 ").status_code == 200
    assert patch(look, profile={"face": "수정"}).status_code == 409
    assert patch(look, profile_owner_id=base, profile={"height_cm": 165}, cover_id=base).status_code == 422
    assert patch(look_name="기본").json()["profile"] == profile
    combined = patch(look, profile_owner_id=base, profile={"build": "긴 팔다리"}, look_description="노란 재킷")
    profile["build"] = "긴 팔다리"
    assert combined.json()["profile"] == profile
    assert patch(profile={"weight_kg": None, "face": ""}).status_code == 200
    del profile["weight_kg"], profile["face"]
    items = {item["id"]: item["library"] for item in client.get("/characters").json()}
    assert items[base]["profile"] == profile
    assert items[look]["profile"] == profile
    assert items[look]["look_description"] == "노란 재킷"
    assert items[base]["look_description"] == ""
    assert patch(look, profile_owner_id=base, profile={"underbust_cm": None}).status_code == 200
    del profile["underbust_cm"]
    assert patch(look, parent_id=None).json()["profile"] == profile
    assert patch(look, profile_owner_id=base, profile={"face": "수정"}).status_code == 409
    assert patch(look, profile={"height_cm": 172}).status_code == 200
    assert patch(look, parent_id=base).status_code == 200
    assert patch(look, parent_id=None).json()["profile"]["height_cm"] == 172
    with SessionLocal() as db:
        assert db.get(ArtifactRecord, base).metadata_json == original


def test_training_uses_only_selected_character_images(client, monkeypatch):
    character_id = make_character(client, "mori")
    listed = client.get("/characters").json()[0]
    photos = [item["artifact_id"] for item in listed["images"]]
    packed = []
    def submit(ids):
        return client.post(f"/characters/{character_id}/lora-training",
                           json={"trigger_word": "mori", "image_artifact_ids": ids})

    monkeypatch.setattr("app.infrastructure.persistence.artifact_operations.get_fal_generation_services",
                        lambda: SimpleNamespace(submit_lora_training=lambda **kw: {"request_id": "test", "status": "IN_QUEUE"}))
    monkeypatch.setattr("app.infrastructure.persistence.artifact_operations.get_r2_training_dataset_store",
                        lambda: SimpleNamespace(put_archive=lambda **kw: SimpleNamespace(
                            download_url="test", uri="test", bucket="test", key="test",
                            sha256="test", size_bytes=10, expires_at="test")))
    monkeypatch.setattr("app.character_lora.build_captioned_lora_archive",
                        lambda images, trigger_word: packed.extend(images) or b"PK-test")
    assert submit(photos[:3]).status_code == 422
    assert submit(photos[:3] + [photos[0]]).status_code == 422
    assert submit(photos[:3] + [character_id]).status_code == 422
    assert not packed
    chosen = photos[1:5]
    result = submit(chosen[::-1])
    assert result.status_code == 202
    assert [row[0] for row in packed] == [item["role"] for item in listed["images"][1:5]]
    with SessionLocal() as db:
        training = db.get(ArtifactRecord, result.json()["training_artifact_id"])
        assert training.metadata_json["image_artifact_ids"] == chosen
        assert training.input_artifact_ids == [character_id, *chosen]
