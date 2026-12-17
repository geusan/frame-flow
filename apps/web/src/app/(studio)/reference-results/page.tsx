"use client";

import { Suspense } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ReferenceResultDetail } from "@/components/views/reference-results-view";
import { AnalysisBrowser } from "@/features/references/analysis-browser";

function ResultsRoute() {
  const { id } = useParams<{ id?: string }>();
  const router = useRouter();
  const params = useSearchParams();
  const q = params.get("q") ?? "";
  const sort = params.get("sort") ?? "newest";
  if (!id) return <AnalysisBrowser initialQuery={q} initialSort={sort} anchor={params.get("selected") ?? ""} />;
  const fromLibrary = params.get("from") === "references";
  const libraryParams = new URLSearchParams(params);
  libraryParams.delete("from");
  const back = fromLibrary
    ? "/references?" + libraryParams
    : "/reference-results?" + new URLSearchParams({ q, sort, selected: id });
  return <ReferenceResultDetail
    key={id} artifactId={id} embedded={false}
    backLabel={fromLibrary ? "Reference Library" : "All results"}
    onBack={() => router.replace(back, { scroll: false })}
    initialTime={Number(params.get("at")) || 0}
    initialTrack={params.get("track") === "speech" ? "speech" : "text"}
    query={fromLibrary ? "" : q}
  />;
}

export default function ReferenceResultsPage() {
  return <Suspense fallback={<div className="route-loading">Loading…</div>}><ResultsRoute /></Suspense>;
}
