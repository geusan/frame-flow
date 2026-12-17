import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { AudioLines, Captions, CheckCircle2, Download, FileAudio, FileJson, FolderPlus, Music2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { frameflowApi } from "@/lib/api";
import { maximizePlaybackVolume } from "@/lib/media";
import { contentUrl } from "./analysis-data";
import type { ReferenceManifest } from "./analysis-model";

export function AudioCard({ manifest, active }: { manifest: ReferenceManifest; active: boolean }) {
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!active) container.current?.querySelectorAll("audio").forEach(audio => audio.pause());
  }, [active]);
  const [exporting, setExporting] = useState<Record<string, boolean>>({});
  const [exported, setExported] = useState<Record<string, string>>({});
  const [exportError, setExportError] = useState<string | null>(null);
  const audioArtifacts = [
    ["audio_mix", "Original mix", FileAudio],
    ["vocals", "Vocals stem", AudioLines],
    ["accompaniment", "Accompaniment", Music2],
  ] as const;
  const artifactLinks = [
    ["subtitle", "Subtitle SRT", Captions],
    ["transcript", "Transcript JSON", FileJson],
  ] as const;

  const addToAudio = async (artifactId: string) => {
    setExporting((current) => ({ ...current, [artifactId]: true }));
    setExportError(null);
    try {
      const asset = await frameflowApi.createAudioAsset(artifactId);
      setExported((current) => ({ ...current, [artifactId]: asset.artifact_id }));
      window.dispatchEvent(new Event("frameflow:workspace-changed"));
    } catch (error) {
      setExportError(error instanceof Error ? error.message : "Audio asset 저장에 실패했습니다.");
    } finally {
      setExporting((current) => ({ ...current, [artifactId]: false }));
    }
  };

  return (
    <div className="rr-audio" ref={container}>
      <p>Audio separation · {manifest.audio.separation.status} · {manifest.audio.separation.type ?? "no stems"}</p>
        <div className="reference-audio-stems">
          {audioArtifacts.map(([key, label, Icon]) => {
            const artifactId = manifest.artifacts[key];
            if (!artifactId) return null;
            const savedId = exported[artifactId];
            return <section key={key}>
              <header><span><Icon size={14} /><strong>{label}</strong></span><small>{key.replaceAll("_", " ")}</small></header>
              <audio controls preload="none" src={contentUrl(artifactId)} aria-label={`${label} preview`} onPlay={(event) => maximizePlaybackVolume(event.currentTarget)} />
              <div>
                <Button variant="ghost" size="sm" asChild><a href={contentUrl(artifactId)} target="_blank" rel="noreferrer"><Download size={12} /> Download</a></Button>
                {savedId
                  ? <Button variant="secondary" size="sm" asChild><Link href={`/asset/audio/${encodeURIComponent(savedId)}`}><CheckCircle2 size={12} /> Open Audio</Link></Button>
                  : <Button size="sm" type="button" onClick={() => void addToAudio(artifactId)} disabled={exporting[artifactId]}>{exporting[artifactId] ? <RefreshCw size={12} className="spin" /> : <FolderPlus size={12} />}{exporting[artifactId] ? "Saving…" : "Add to Audio"}</Button>}
              </div>
            </section>;
          })}
        </div>
        {exportError && <p className="reference-audio-export-error">{exportError}</p>}
        <div className="reference-download-grid">
          {artifactLinks.map(([key, label, Icon]) => manifest.artifacts[key] && (
            <Button variant="secondary" asChild key={key}><a href={contentUrl(manifest.artifacts[key])} target="_blank" rel="noreferrer"><Icon size={13} />{label}<Download size={12} /></a></Button>
          ))}
        </div>
    </div>
  );
}
