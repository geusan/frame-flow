import type { AssetLibraryExtent, AssetLibraryFilters, AssetLibraryRole } from "@/lib/api";

export const DEFAULT_LIBRARY_FILTERS: AssetLibraryFilters = { q: "", view: "results", tag: "", grouped: true, sort: "newest" };
export const ROLE_LABELS: Record<AssetLibraryRole, string> = { source: "원본·소재", intermediate: "중간 결과", result: "결과물", unknown: "미분류" };
export const EXTENT_LABELS: Record<AssetLibraryExtent, string> = { full: "전체본", segment: "구간 클립", frame: "추출 프레임", unknown: "범위 미분류" };

export function extentLabel(extent: AssetLibraryExtent, isImage: boolean) {
  if (isImage && extent === "full") return "전체 이미지";
  if (isImage && extent === "segment") return "부분 이미지";
  return EXTENT_LABELS[extent];
}

export function mediaTimestamp(seconds: number) {
  const whole = Math.floor(Math.max(0, seconds));
  return `${Math.floor(whole / 60).toString().padStart(2, "0")}:${(whole % 60).toString().padStart(2, "0")}`;
}

export function assetLibraryHref(asset: { type: string; id: string }) {
  const kind = asset.type === "Image" ? "images" : asset.type === "Audio" ? "audio" : "videos";
  return `/asset/${kind}/${encodeURIComponent(asset.id)}`;
}

export function parseAssetTags(text: string) {
  return [...new Set(text.split(",").map((tag) => tag.trim()).filter(Boolean))];
}
