"use client";

import { useState } from "react";
import { Download, ExternalLink, Waves, X } from "lucide-react";

import { useSelectedLibraryAsset } from "@/lib/use-library-page";
import { AssetLibraryBrowser } from "@/components/assets/library-browser";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import type { ArtifactListItem } from "@/lib/api";
import { maximizePlaybackVolume } from "@/lib/media";

function formatBytes(value: number): string {
  if (!value) return "Size unavailable";
  if (value < 1_000_000) return `${Math.round(value / 1_000)} KB`;
  return `${(value / 1_000_000).toFixed(1)} MB`;
}

function formatDuration(durationMs: number): string {
  if (!durationMs) return "Duration on playback";
  const seconds = Math.round(durationMs / 1000);
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}

function sourceLabel(source: string): string {
  return {
    canvas_upload: "File upload",
    generated: "Generated",
    reference_audio_export: "Reference Analyzer",
  }[source] ?? source.replaceAll("_", " ");
}

function Waveform() {
  return <span className="audio-asset-waveform" aria-hidden>{[17, 29, 42, 23, 48, 33, 54, 21, 38, 46, 25, 50, 31, 41, 19, 35, 47, 26, 39, 18].map((height, index) => <i style={{ height: `${height}%` }} key={`${height}-${index}`} />)}</span>;
}

function AudioDetail({ asset, onClose }: { asset: ArtifactListItem; onClose: () => void }) {
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className="audio-asset-dialog z-[111]" overlayClassName="scene-search-backdrop">
      <DialogDescription className="sr-only">Listen to and download {asset.filename}</DialogDescription>
      <div className="scene-search-head"><span><small>Audio asset</small><DialogTitle asChild><strong title={asset.filename}>{asset.filename}</strong></DialogTitle></span><DialogClose asChild><button type="button" aria-label="Close audio"><X size={16} /></button></DialogClose></div>
      <div className="audio-asset-dialog-body">
        <span className="audio-asset-dialog-icon"><Waves size={30} /></span>
        <Waveform />
        <audio controls autoPlay preload="metadata" src={asset.url} aria-label={`${asset.filename} player`} onPlay={(event) => maximizePlaybackVolume(event.currentTarget)} />
        <div className="audio-asset-dialog-meta">
          <span><small>Source</small><strong>{sourceLabel(asset.source)}</strong></span>
          <span><small>Duration</small><strong>{formatDuration(asset.duration_ms)}</strong></span>
          <span><small>Size</small><strong>{formatBytes(asset.size_bytes)}</strong></span>
          <span><small>Created</small><strong>{new Date(asset.created_at).toLocaleString("ko-KR")}</strong></span>
        </div>
      </div>
      <div className="audio-asset-dialog-foot"><code>{asset.id}</code><div><Button variant="secondary" asChild><a href={asset.url} download><Download size={13} /> Download</a></Button><Button asChild><a href={asset.url} target="_blank" rel="noreferrer"><ExternalLink size={13} /> Open original</a></Button></div></div>
    </DialogContent>
  </Dialog>;
}

export function AudioLibrary({ selectedAssetId, onOpenAsset, onCloseAsset }: { selectedAssetId?: string; onOpenAsset: (artifactId: string) => void; onCloseAsset: () => void }) {
  const [openedAsset, setOpenedAsset] = useState<ArtifactListItem | null>(null);
  const detail = useSelectedLibraryAsset(selectedAssetId);
  const selectedAsset = openedAsset?.id === selectedAssetId ? openedAsset : detail.asset;

  return <div className="view-page asset-page audio-asset-page">
    {detail.error && <div className="asset-library-state error">{detail.error}</div>}
    <AssetLibraryBrowser media="audio" onOpenAsset={(asset) => { setOpenedAsset(asset); onOpenAsset(asset.id); }} />
    {selectedAsset && <AudioDetail asset={selectedAsset} onClose={onCloseAsset} key={selectedAsset.id} />}
  </div>;
}
