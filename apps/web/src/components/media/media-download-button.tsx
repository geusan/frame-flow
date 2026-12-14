"use client";

import { Download } from "lucide-react";

import { Button } from "@/components/ui/button";
import { API_BASE } from "@/lib/api";
import { mediaDownloadUrl, type DownloadMedia } from "@/lib/media";

export function MediaDownloadButton({ inline = false, ...media }: DownloadMedia & { inline?: boolean }) {
  const href = mediaDownloadUrl(media, API_BASE);
  if (!href) return null;
  const label = `${media.title} ${media.kind === "video" ? "영상" : "이미지"} 다운로드`;
  return <Button
    asChild
    variant="ghost"
    size={inline ? "sm" : "icon"}
    className={`nodrag nopan nokey border-white/25 bg-black/65 text-white shadow-sm backdrop-blur-sm hover:bg-black/85 ${inline ? "" : "absolute top-2 left-2 z-10"}`}
  >
    <a
      href={href}
      download
      referrerPolicy="no-referrer"
      draggable={false}
      aria-label={label}
      title={label}
      onClick={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Download size={16} aria-hidden="true" />
      {inline && "다운로드"}
    </a>
  </Button>;
}
