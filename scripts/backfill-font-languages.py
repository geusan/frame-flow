"""Analyze persisted font files, checkpointing only computed search metadata.

Run inside the API image. Range reads avoid downloading gigabytes of outlines;
ETags and SFNT checksums verify those reads, with full SHA-256 fallback.
"""
from concurrent.futures import ThreadPoolExecutor, as_completed
from collections import Counter
import argparse
import hashlib
import json
import time

from sqlalchemy import select, update
from app.database import SessionLocal, FontRecord, ArtifactRecord
from app.font_languages import analyze_font_ranges, analyze_font_languages, language_catalog
from app.storage import get_artifact_storage, storage_location, S3CompatibleObjectStorage


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workers", type=int, default=24, choices=range(1, 33))
    args = parser.parse_args()
    revision = language_catalog()["revision"]
    jobs = {}
    stores = {}
    with SessionLocal() as db:
        for font, artifact in db.execute(select(FontRecord, ArtifactRecord).join(ArtifactRecord, ArtifactRecord.id == FontRecord.artifact_id)):
            current = font.language_support_json or {}
            if current.get("revision") == revision and current.get("sha256") == artifact.sha256 and current.get("status") == "ready":
                continue
            location = artifact.metadata_json.get("storage") or {}
            store_key = (location.get("profile_id"), location.get("provider"))
            if store_key not in stores:
                stores[store_key] = get_artifact_storage(artifact.uri, artifact.metadata_json)
            jobs[artifact.id] = {"artifact_id": artifact.id, "sha256": artifact.sha256, "size": int(location.get("size_bytes") or 0), "location": storage_location(artifact.uri, artifact.metadata_json), "store": stores[store_key]}
    print(json.dumps({"pending_files": len(jobs), "revision": revision}), flush=True)

    def analyze(job):
        storage = job["store"]
        bucket, key = job["location"]
        etag = None
        transferred = 0
        def read_range(start, length):
            nonlocal etag, transferred
            options = {"IfMatch": etag} if etag else {}
            response = storage.client.get_object(Bucket=bucket, Key=key, Range=f"bytes={start}-{start + length - 1}", **options)
            body = response["Body"]
            try:
                data = body.read(length + 1)
            finally:
                body.close()
            if len(data) != length or not response.get("ContentRange", "").startswith(f"bytes {start}-"):
                raise ValueError("storage did not return the requested font range")
            etag = response.get("ETag")
            if not etag:
                raise ValueError("range response did not include a stable ETag")
            transferred += len(data)
            return data
        for attempt in range(3):
            try:
                try:
                    if not isinstance(storage, S3CompatibleObjectStorage):
                        raise ValueError("range reads unavailable")
                    result = analyze_font_ranges(read_range, job["size"], job["sha256"])
                except ValueError:
                    content = storage.get_bytes(bucket=bucket, key=key)
                    if hashlib.sha256(content).hexdigest() != job["sha256"]:
                        raise ValueError("stored font SHA-256 differs from its artifact")
                    transferred += len(content)
                    result = analyze_font_languages(content, job["sha256"])
                return job, result, transferred
            except Exception as exc:
                if attempt == 2:
                    return job, {"status": "error", "error": f"{type(exc).__name__}: {exc}"}, transferred
                time.sleep(attempt + 1)
    counts = Counter()
    byte_count = 0
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        for future in as_completed([pool.submit(analyze, job) for job in jobs.values()]):
            job, result, transferred = future.result()
            byte_count += transferred
            counts[result["status"]] += 1
            if result["status"] != "error":
                with SessionLocal() as db:
                    # Keep every profile of this immutable file in agreement;
                    # don't alter user tags, calibration or any render snapshot.
                    db.execute(update(FontRecord).where(FontRecord.artifact_id == job["artifact_id"]).values(language_support_json=result))
                    db.commit()
            else:
                print(json.dumps({"artifact_id": job["artifact_id"], **result}), flush=True)
            if sum(counts.values()) % 100 == 0:
                print(json.dumps({"done": sum(counts.values()), "total": len(jobs), "results": dict(counts), "bytes_read": byte_count}), flush=True)
    print(json.dumps({"complete": True, "results": dict(counts), "bytes_read": byte_count}), flush=True)


if __name__ == "__main__":
    main()
