"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { ReferenceLibrary } from "@/components/views/reference-library";

function ReferencesRoute() {
  const params = useSearchParams();
  return <ReferenceLibrary allowFormatExtraction={false} autoRefresh initialSearch={params.toString()} />;
}

export default function ReferencesPage() {
  return <Suspense fallback={<div className="view-page ref-library">Loading references…</div>}><ReferencesRoute /></Suspense>;
}
