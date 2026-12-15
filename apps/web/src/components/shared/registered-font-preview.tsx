"use client";

import { useEffect, useRef, useState } from "react";
import type { RegisteredFont } from "@/lib/api";
import { fontPreviewStyle, retainFontPreview } from "@/lib/fonts";

export function RegisteredFontPreview({ font, sample }: { font: RegisteredFont; sample: string }) {
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const root = useRef<HTMLDivElement>(null);
  const { css_family, sha256, url, style, weight } = font;
  useEffect(() => {
    let active = true;
    let preview: ReturnType<typeof retainFontPreview> | undefined;
    const observer = new IntersectionObserver((entries) => {
      if (!active || !entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      preview = retainFontPreview({ css_family, sha256, url, style, weight });
      preview.ready.then(() => { if (active) setStatus("ready"); }).catch(() => { if (active) setStatus("error"); });
    }, { rootMargin: "100px" });
    if (root.current) observer.observe(root.current);
    return () => { active = false; observer.disconnect(); preview?.release(); };
  }, [css_family, sha256, url, style, weight]);
  return <div className="font-preview" ref={root}>
    <span dir="auto" style={{ ...fontPreviewStyle(font), visibility: status === "ready" ? "visible" : "hidden" }}>{sample}</span>
    <small>{status === "loading" ? "미리보기 불러오는 중…" : status === "error" ? "미리보기를 불러오지 못했습니다." : `Visual scale ${font.size_adjust.toFixed(3)} · 1.000 is the font's native em size`}</small>
  </div>;
}
