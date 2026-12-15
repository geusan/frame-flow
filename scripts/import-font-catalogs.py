#!/usr/bin/env python3
"""Resumable bulk clicks of the same import endpoints used by the font UI.

Each style gets an atomic receipt. Existing files are deduplicated by the registry.
Run again with --retry-errors after fixing a source; never suppress license checks.
"""
from __future__ import annotations

import argparse
import asyncio
from collections import Counter
from datetime import datetime, timezone
import hashlib
import json
import signal
from pathlib import Path
import time

import httpx


def write_json(path: Path, value: object) -> None:
    temporary = path.with_suffix(".tmp")
    temporary.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n")
    temporary.replace(path)


async def run(args):
    stopping = asyncio.Event()
    asyncio.get_running_loop().add_signal_handler(signal.SIGINT, stopping.set)
    root = Path(args.output)
    receipts = root / "receipts"
    receipts.mkdir(parents=True, exist_ok=True)
    manifest_path = root / "manifest.json"
    async with httpx.AsyncClient(base_url=args.api, timeout=httpx.Timeout(240, connect=15), limits=httpx.Limits(max_connections=args.workers + 4)) as client:
        if manifest_path.exists():
            manifest = json.loads(manifest_path.read_text())
        else:
            google = []
            offset = 0
            while True:
                response = await client.get("/fonts/google", params={"offset": offset, "limit": 48})
                response.raise_for_status()
                data = response.json()
                google.extend(data["items"])
                offset += len(data["items"])
                if offset >= data["total"]:
                    break
                if not data["items"]:
                    raise RuntimeError("Google catalog pagination stopped before its total")
            noonnu = json.loads(Path("apps/api/app/noonnu_sources.v1.json").read_text())["fonts"].values()
            manifest = {"created_at": datetime.now(timezone.utc).isoformat(), "families": [
                *[{"source": "google", "name": entry["family"], "key": entry["family"], "variants": entry["variants"], "metadata": entry} for entry in google],
                *[{"source": "noonnu", "name": entry["name"], "key": entry["id"], "variants": [face["key"] for face in entry["variants"]]} for entry in noonnu],
            ]}
            write_json(manifest_path, manifest)
        totals = Counter()
        for entry in manifest["families"]:
            totals[entry["source"] + "_families"] += 1
            totals[entry["source"] + "_styles"] += len(entry["variants"])
        counts = Counter()
        failures = []
        started = time.monotonic()

        def report():
            summary = {"catalog": dict(totals), "results": dict(counts), "updated_at": datetime.now(timezone.utc).isoformat(), "elapsed_seconds": round(time.monotonic() - started), "failures": failures}
            write_json(root / "summary.json", summary)

        google_sem = asyncio.Semaphore(args.workers)
        noonnu_sem = asyncio.Semaphore(args.noonnu_workers)
        noonnu_gate = asyncio.Lock()
        next_noonnu_request = 0.0

        async def pace_noonnu():
            nonlocal next_noonnu_request
            async with noonnu_gate:
                await asyncio.sleep(max(0, next_noonnu_request - time.monotonic()))
                next_noonnu_request = time.monotonic() + 1.1

        async def family(entry):
            source = entry["source"]
            async with (google_sem if source == "google" else noonnu_sem):
                for variant in sorted(entry["variants"], key=lambda value: (value != "400", value)):
                    if stopping.is_set():
                        return
                    identity = f"{source}:{entry['key']}:{variant}"
                    path = receipts / (hashlib.sha256(identity.encode()).hexdigest() + ".json")
                    previous = json.loads(path.read_text()) if path.exists() else None
                    if previous and (previous["status"] in {"registered", "existing", "restricted"} or not args.retry_errors):
                        counts[source + ":" + previous["status"]] += 1
                        if previous["status"] not in {"registered", "existing"}:
                            failures.append(previous)
                        continue
                    payload = {"family" if source == "google" else "font_id": entry["key"], "variant": variant}
                    record = {"identity": identity, "source": source, "name": entry["name"], "variant": variant}
                    for attempt in range(3):
                        try:
                            if source == "noonnu":
                                await pace_noonnu()
                            response = await client.post(f"/fonts/{source}/import", json=payload)
                            if response.status_code >= 500 or response.status_code == 429:
                                if attempt < 2:
                                    await asyncio.sleep(5 * (attempt + 1))
                                    continue
                            data = response.json()
                            if response.is_success:
                                record.update(status="registered" if data["created"] else "existing", font_id=data["id"], artifact_id=data["artifact_id"], sha256=data["sha256"], size_bytes=data["size_bytes"], tags=data.get("tags", []))
                            else:
                                reason = str(data.get("detail", data))
                                restricted = response.status_code == 422 and any(word in reason for word in ("사용 범위", "라이선스", "무료 폰트"))
                                record.update(status="restricted" if restricted else "error", http_status=response.status_code, error=reason)
                            break
                        except (httpx.HTTPError, ValueError) as exc:
                            record.update(status="error", error=f"{type(exc).__name__}: {exc}")
                            if attempt < 2:
                                await asyncio.sleep(5 * (attempt + 1))
                    record["checked_at"] = datetime.now(timezone.utc).isoformat()
                    write_json(path, record)
                    counts[source + ":" + record["status"]] += 1
                    if record["status"] not in {"registered", "existing"}:
                        failures.append(record)
                    report()
                    if sum(counts.values()) % 25 == 0:
                        print(json.dumps({"done": sum(counts.values()), "results": dict(counts)}, ensure_ascii=False), flush=True)
                    await asyncio.sleep(1.2 if source == "noonnu" else 0.15)
        print(json.dumps(dict(totals), ensure_ascii=False), flush=True)
        await asyncio.gather(*(family(entry) for entry in manifest["families"]))
        report()
        print(json.dumps({"complete": not stopping.is_set(), "results": dict(counts)}, ensure_ascii=False), flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--api", default="http://localhost:8000")
    parser.add_argument("--output", default="output/font-bulk-import-20261004")
    parser.add_argument("--workers", type=int, default=4, choices=range(1, 17))
    parser.add_argument("--noonnu-workers", type=int, default=2, choices=range(1, 9))
    parser.add_argument("--retry-errors", action="store_true")
    asyncio.run(run(parser.parse_args()))
