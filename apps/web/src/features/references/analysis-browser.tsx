"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowUpRight, RefreshCw, SearchX, X } from "lucide-react";
import { SearchField } from "@/components/shared/search-field";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { fetchReferenceResults } from "./analysis-data";
import { formatDate, formatTime, resultCounts, resultCreator, resultTitle, searchResult, type Cue, type ReferenceResult } from "./analysis-model";
import { AnalysisStrip } from "./analysis-frame";

function ResultCard({ result, matches, params }: { result: ReferenceResult; matches: Cue[]; params: string }) {
  const { manifest, asset } = result;
  const href = "/reference-results/" + encodeURIComponent(asset.id) + "?" + params;
  const complete = manifest.quality.completeness === "complete";
  const title = resultTitle(result);
  return (
    <article className="rr-card" id={asset.id}>
      <Link href={href} prefetch={false} className="rr-main">
        <div className="rr-frames">
          <AnalysisStrip result={result} />
          <span className="rr-duration">{formatTime(manifest.source.duration_ms)}</span>
        </div>
        <div className="rr-description">
          <div className="rr-byline">
            <span>{[resultCreator(result), manifest.speech.language_code].filter(Boolean).join(" · ") || "No speech"}</span>
            <Badge variant={complete ? "success" : "warning"}>{manifest.quality.completeness}</Badge>
          </div>
          <h3 title={title}>{title}</h3>
          <div className="rr-counts">
            {resultCounts(manifest).map(label => <span key={label}>{label}</span>)}
          </div>
          <div className="rr-byline"><time dateTime={asset.created_at}>{formatDate(asset.created_at)}</time><ArrowUpRight size={15} /></div>
        </div>
      </Link>
      {matches.length > 0 && <div className="rr-matches">
        {matches.map((match, i) => (
          <Link key={i} prefetch={false} href={href + "&at=" + match.start + "&track=" + match.kind}>
            <time>{formatTime(match.start)}</time><span>{match.label}</span>
          </Link>
        ))}
      </div>}
    </article>
  );
}

export function AnalysisBrowser({ initialQuery, initialSort, anchor }: { initialQuery: string; initialSort: string; anchor: string }) {
  const selected = useRef(anchor);
  const [query, setQuery] = useState(initialQuery);
  const [sort, setSort] = useState(initialSort);
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<{ results: ReferenceResult[]; missing: number; error?: string }>();

  useEffect(() => {
    const controller = new AbortController();
    fetchReferenceResults(controller.signal, revision > 0).then(value => {
      if (!controller.signal.aborted) setData(value);
    }).catch(error => {
      if (!controller.signal.aborted) setData({ results: [], missing: 0, error: error instanceof Error ? error.message : "Could not load results." });
    });
    return () => controller.abort();
  }, [revision]);

  useEffect(() => {
    if (!data || !selected.current) return;
    document.getElementById(selected.current)?.scrollIntoView({ block: "center" });
    selected.current = "";
  }, [data]);

  const visible = useMemo(() => (data?.results ?? [])
    .map(result => ({ result, ...searchResult(result, query) }))
    .filter(row => row.found)
    .sort((a,b) => {
      if (sort === "duration") return b.result.manifest.source.duration_ms - a.result.manifest.source.duration_ms;
      if (sort === "shots") return b.result.manifest.visual.shots.length - a.result.manifest.visual.shots.length;
      return b.result.asset.created_at.localeCompare(a.result.asset.created_at);
    }), [data, query, sort]);

  const params = new URLSearchParams({ q: query, sort }).toString();
  useEffect(() => {
    if (window.location.pathname !== "/reference-results") return;
    const url = "/reference-results" + (query || sort !== "newest" ? "?" + params : "");
    if (url !== location.pathname + location.search) window.history.replaceState(null, "", url);
  }, [query, sort, params]);
  return (
    <div className="view-page ref-results">
      <div className="ref-heading">
        <div><h2>Reference Results <span>{data && visible.length}</span></h2></div>
        <div className="ref-actions">
          <Button variant="secondary" asChild><Link href="/references">Reference Library</Link></Button>
          <Button variant="secondary" size="icon" aria-label="Refresh" disabled={!data} onClick={() => { setData(undefined); setRevision(n => n + 1); }}><RefreshCw size={15} /></Button>
        </div>
      </div>
      <div className="ref-filters">
        <SearchField type="search" placeholder="Search title, channel, transcript, text or model…" aria-label="Search results" value={query} onChange={e => setQuery(e.target.value)} />
        {query && <Button variant="ghost" size="icon" aria-label="Clear search" onClick={() => setQuery("")}><X size={15} /></Button>}
        <NativeSelect aria-label="Sort results" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="newest">Newest first</option><option value="duration">Longest first</option><option value="shots">Most shots</option>
        </NativeSelect>
      </div>
      {!data && <div className="ref-empty" role="status"><RefreshCw size={18} className="spin inline" /> Loading analyses…</div>}
      {data && (data.error || data.missing > 0) && <p role="alert" className="rr-error">{data.error || data.missing + "건의 분석 결과를 불러오지 못했습니다."}</p>}
      {data && !visible.length && !data.error && !data.missing && <div className="ref-empty">
        <SearchX size={25} className="inline" />
        {query ? <><p>일치하는 분석 결과가 없습니다.</p><Button variant="secondary" onClick={() => setQuery("")}>Clear search</Button></> :
          <p>Canvas에서 Video Reference Analyzer를 실행하면 분석 결과가 여기에 표시됩니다.</p>}
      </div>}
      <div className="rr-grid">{visible.map(row => <ResultCard key={row.result.asset.id} result={row.result} matches={row.matches} params={params} />)}</div>
    </div>
  );
}
