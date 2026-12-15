#!/usr/bin/env python3
"""Reconcile every catalog style with its receipt and the actual Font Registry."""
import argparse
from collections import Counter
from datetime import datetime, timezone
import hashlib
import html
import json
from pathlib import Path
from urllib.parse import quote

import httpx


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", default="output/font-bulk-import-20261004")
    parser.add_argument("--api", default="http://localhost:8000")
    args = parser.parse_args()
    root = Path(args.output)
    manifest = json.loads((root / "manifest.json").read_text())
    response = httpx.get(args.api + "/fonts", params={"include_retired": "true"}, timeout=120)
    response.raise_for_status()
    fonts = {font["id"]: font for font in response.json()}
    entries = []
    counts = Counter()
    families = Counter()
    for family in manifest["families"]:
        families[family["source"]] += 1
        for variant in family["variants"]:
            identity = f"{family['source']}:{family['key']}:{variant}"
            receipt_path = root / "receipts" / (hashlib.sha256(identity.encode()).hexdigest() + ".json")
            receipt = json.loads(receipt_path.read_text()) if receipt_path.exists() else {"status": "pending"}
            font = fonts.get(receipt.get("font_id"))
            status = receipt["status"]
            if status in {"registered", "existing"} and (not font or font["sha256"] != receipt["sha256"]):
                status = "mismatch"
            counts[status] += 1
            entry = {"source": family["source"], "family": family["name"], "key": family["key"], "variant": variant, "status": status,
                     "font_id": receipt.get("font_id"), "artifact_id": receipt.get("artifact_id"), "tags": font.get("tags", []) if font else [],
                     "size_bytes": font.get("size_bytes", 0) if font else 0, "error": receipt.get("error"),
                     "source_url": f"https://noonnu.cc/font_page/{family['key']}" if family["source"] == "noonnu" else "https://fonts.google.com/specimen/" + quote(family["name"], safe=""),
                     "url": font.get("url") if font else None}
            entries.append(entry)
    registered_ids = {entry["font_id"] for entry in entries if entry["status"] in {"registered", "existing"}}
    summary = {"checked_at": datetime.now(timezone.utc).isoformat(), "families": dict(families), "styles": len(entries),
               "results": dict(counts), "unique_registered_fonts": len(registered_ids),
               "registered_bytes": sum(fonts[key]["size_bytes"] for key in registered_ids),
               "fonts_without_tags": sum(not fonts[key].get("tags") for key in registered_ids),
               "restricted_families": len({(entry["source"], entry["key"]) for entry in entries if entry["status"] == "restricted"})}
    (root / "report.json").write_text(json.dumps({"summary": summary, "fonts": entries}, ensure_ascii=False, indent=2) + "\n")
    labels = {"registered": "등록 완료", "existing": "중복 재사용", "restricted": "사용 조건 확인", "error": "다운로드 오류", "pending": "진행 예정", "mismatch": "대조 불일치"}
    rows = []
    for entry in entries:
        tags = " · ".join(entry["tags"])
        search = html.escape((entry["family"] + " " + tags).casefold(), quote=True)
        link = f'<a href="{html.escape(entry["url"], quote=True)}">등록 파일</a>' if entry["url"] else ""
        rows.append(f'<tr data-search="{search}" data-source="{entry["source"]}" data-status="{entry["status"]}"><td>{"Google Fonts" if entry["source"] == "google" else "눈누"}</td><td><a href="{html.escape(entry["source_url"], quote=True)}">{html.escape(entry["family"])}</a></td><td>{html.escape(entry["variant"])}</td><td>{labels[entry["status"]]}<small>{html.escape(entry["error"] or "")}</small>{link}</td><td>{html.escape(tags)}</td></tr>')
    template = '''<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>폰트 전체 등록 결과</title><style>body{margin:0;background:#f6f7f4;color:#20261e;font:14px/1.6 system-ui,sans-serif}main{max-width:1500px;margin:36px auto;padding:0 24px}h1{margin:0}p,small{color:#667160}small{display:block;max-width:350px}.counts{display:flex;flex-wrap:wrap;gap:12px;margin:20px 0}.counts span{background:#fff;padding:12px 18px;border:1px solid #dce2d7;border-radius:8px}.counts b{display:block;font-size:24px}input,select{padding:10px;border:1px solid #cad3c5;border-radius:6px;font:inherit}input{width:min(460px,80%)}.filters{display:flex;flex-wrap:wrap;gap:10px}table{width:100%;border-collapse:collapse;margin-top:18px;background:white}th,td{padding:10px 12px;border-bottom:1px solid #e4e8df;text-align:left;vertical-align:top}th{position:sticky;top:0;background:#eaf0e6}a{color:#345d31}tr[hidden]{display:none}td:last-child{max-width:420px}nav{display:flex;gap:16px;margin-bottom:20px}</style><main><h1>폰트 전체 등록 결과</h1><p>CHECKED · 눈누와 Google Fonts의 모든 스타일을 실제 등록 결과와 대조했습니다.</p><nav><a href="http://localhost:3000/settings/fonts">폰트 관리 화면</a><a href="report.json">전체 JSON</a></nav>COUNTS<div class="filters"><input id="q" aria-label="이름 및 태그 검색" placeholder="이름 또는 태그 검색"><select id="source" aria-label="제공처"><option value="">모든 제공처</option><option value="google">Google Fonts</option><option value="noonnu">눈누</option></select><select id="status" aria-label="등록 상태"><option value="">모든 상태</option>OPTIONS</select><span id="count"></span></div><table><thead><tr><th>제공처</th><th>폰트</th><th>스타일</th><th>결과</th><th>특징 태그</th></tr></thead><tbody>ROWS</tbody></table></main><script>const rows=[...document.querySelectorAll('tbody tr')];function filter(){const words=document.querySelector('#q').value.toLowerCase().split(/[\\s,#]+/).filter(Boolean);const source=document.querySelector('#source').value;const status=document.querySelector('#status').value;let n=0;for(const r of rows){r.hidden=!((!source||r.dataset.source===source)&&(!status||r.dataset.status===status)&&words.every(w=>r.dataset.search.includes(w)));if(!r.hidden)n++;}document.querySelector('#count').textContent=n.toLocaleString()+'개 스타일';}for(const id of ['q','source','status'])document.getElementById(id).addEventListener('input',filter);filter();</script></html>'''
    metrics = [(summary["styles"], "전체 스타일"), (len(registered_ids), "등록 파일"), (counts["registered"] + counts["existing"], "적용 가능한 스타일"), (counts["restricted"], "사용 조건 확인"), (counts["error"] + counts["mismatch"] + counts["pending"], "미완료")]
    rendered = template.replace("CHECKED", html.escape(summary["checked_at"])).replace("COUNTS", '<div class="counts">' + "".join(f'<span><b>{number:,}</b>{label}</span>' for number, label in metrics) + '</div>').replace("OPTIONS", "".join(f'<option value="{key}">{value}</option>' for key, value in labels.items())).replace("ROWS", "".join(rows))
    (root / "report.html").write_text(rendered)
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
