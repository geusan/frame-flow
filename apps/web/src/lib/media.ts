import type { CanvasOutput } from "./canvas-model";

export type DownloadMedia = Pick<CanvasOutput, "kind" | "url" | "mimeType" | "title"> & { artifactId?: string };

export function mediaDownloadUrl({ kind, url, mimeType, artifactId }: DownloadMedia, apiBase: string): string | undefined {
  if (kind !== "image" && kind !== "video") return;
  // An image may be the cover of a JSON bundle. A video preview can be a playback proxy.
  const previewId = url?.split(/[?#]/, 1)[0].match(/\/artifacts\/([\w-]+)\/content\/?$/)?.[1];
  if (kind === "video" && !artifactId && mimeType?.startsWith("image/")) return;
  const id = kind === "video" ? artifactId ?? previewId : previewId ?? artifactId;
  if (id) return `${apiBase}/artifacts/${encodeURIComponent(id)}/content?download=true`;
  if (url?.startsWith("blob:") || url?.startsWith(`data:${kind}/`)) return url;
  if (url && /^\/[\w-]/.test(url) && mimeType?.startsWith(`${kind}/`)) return url;
}

export function maximizePlaybackVolume(media: HTMLMediaElement, unmute = true): void {
  media.volume = 1;
  if (unmute) media.muted = false;
}
