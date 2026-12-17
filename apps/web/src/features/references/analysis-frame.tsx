import Image from "next/image";
import { useEffect, useMemo, useRef, useState } from "react";
import { Film } from "lucide-react";
import { contentUrl, framePreviewUrl } from "./analysis-data";
import { previewTimes, sourceId, type ReferenceResult } from "./analysis-model";

export function AnalysisFrame({ result, at }: { result: ReferenceResult; at: number }) {
  const [failed, setFailed] = useState(false);
  const id = sourceId(result.detail);
  if (!id || failed) return <Film size={18} aria-label="Preview unavailable" />;
  // Frame extraction only supports Video and FinalVideo. Imported originals
  // can still be previewed directly by the browser.
  if (result.source && !["Video", "FinalVideo"].includes(result.source.type)) {
    return <video muted playsInline aria-hidden preload="metadata" src={contentUrl(id) + "#t=" + at / 1000} onError={() => setFailed(true)} />;
  }
  return <Image fill unoptimized sizes="160px" loading="lazy" alt="" src={framePreviewUrl(id, at)} onError={() => setFailed(true)} />;
}

// Each server-side frame extraction would download the entire video. For the
// gallery, sample all three frames from one player and release it after decoding.
export function AnalysisStrip({ result }: { result: ReferenceResult }) {
  const strip = useRef<HTMLDivElement>(null);
  const [fallback, setFallback] = useState(false);
  const times = useMemo(() => previewTimes(result.manifest), [result.manifest]);
  const id = sourceId(result.detail);
  useEffect(() => {
    if (!id || !strip.current || fallback) return;
    const frames = strip.current.querySelectorAll("canvas");
    const video = document.createElement("video");
    video.preload = "auto";
    video.playsInline = true;
    video.muted = true;
    let timeout: number | undefined;
    let index = 0;
    const release = () => {
      window.clearTimeout(timeout);
      video.onloadedmetadata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
    };
    const fail = () => {
      release();
      setFallback(true);
    };
    const seek = () => {
      video.currentTime = Math.min(times[index] / 1000, Math.max(0, video.duration - 0.01));
    };
    video.onloadedmetadata = seek;
    video.onerror = fail;
    video.onseeked = () => {
      const canvas = frames[index];
      const context = canvas?.getContext("2d");
      if (!context || !video.videoWidth || !video.videoHeight) return fail();
      const scale = Math.min(1, 480 / Math.max(video.videoWidth, video.videoHeight));
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      canvas.dataset.ready = "true";
      index++;
      if (index === frames.length) release();
      else seek();
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      video.src = contentUrl(id);
      timeout = window.setTimeout(fail, 12000);
    });
    observer.observe(strip.current);
    return () => { observer.disconnect(); release(); };
  }, [id, times, fallback]);

  return <div className="rr-strip" ref={strip} aria-hidden="true">
    {times.map((ms, index) => <span key={index} className="rr-frame">
      {fallback || !id ? <AnalysisFrame result={result} at={ms} /> : <><Film size={18} /><canvas /></>}
    </span>)}
  </div>;
}
