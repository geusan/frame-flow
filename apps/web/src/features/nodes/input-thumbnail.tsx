import Image from "next/image";
import { ImageOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Thumbnail } from "./inspector-values";

// Decode a single frame only while the row is visible. Keep the small canvas,
// not a player or a live decoder, in the inspector.
function VideoFrame({ url, onError }: { url: string; onError: (failed: true) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const video = document.createElement("video");
    video.muted = true;
    video.playsInline = true;
    video.preload = "metadata";
    const release = () => {
      video.onloadedmetadata = video.onloadeddata = video.onseeked = video.onerror = null;
      video.removeAttribute("src");
      video.load();
    };
    const fail = () => { release(); onError(true); };
    video.onerror = fail;
    video.onloadedmetadata = () => {
      if (!video.videoWidth || !video.videoHeight) return fail();
      if (video.duration > 0) video.currentTime = Math.min(0.25, video.duration / 2);
    };
    video.onloadeddata = video.onseeked = () => {
      if (video.seeking || video.readyState < 2) return;
      const context = canvas.getContext("2d");
      if (!context) return fail();
      const scale = 96 / Math.max(video.videoWidth, video.videoHeight);
      canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
      canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      release();
    };
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      observer.disconnect();
      video.src = url;
    });
    observer.observe(canvas);
    return () => { observer.disconnect(); release(); };
  }, [url, onError]);
  return <canvas ref={ref} width={96} height={96} aria-hidden="true" />;
}

export function InputThumbnail({ media, onImageError }: { media: Thumbnail; onImageError?: () => void }) {
  const [failed, setFailed] = useState(false);
  const fail = () => { setFailed(true); onImageError?.(); };
  return <span className="input-thumbnail">
    {failed ? <ImageOff size={17} aria-label="썸네일 없음" /> : media.kind === "video"
      ? <VideoFrame url={media.url} onError={setFailed} />
      : <Image unoptimized src={media.url} alt="" width={48} height={48} onError={fail} />}
  </span>;
}
