import Link from "next/link";
import { useEffect, useState } from "react";
import { ChartNoAxesCombined, ChevronDown, ExternalLink, Film, Play } from "lucide-react";

import { API_BASE, type ReferenceRecord } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

function media(item: ReferenceRecord) {
  const ids = item.metadata.artifact_ids as Record<string, string> | undefined;
  const original = ids?.ReferenceOriginal || item.metadata.original_artifact_id || item.metadata.workflow_video_artifact_id;
  const preview = ids?.ProxyVideo || item.preview_artifact_id || original;
  const url = item.metadata.canonical_url || item.metadata.source_url;
  const stream = (id: unknown) => typeof id === "string" && id ? API_BASE + "/artifacts/" + encodeURIComponent(id) + "/content" : undefined;
  return {
    preview: stream(preview),
    original: stream(original) || (typeof url === "string" && /^https?:\/\//i.test(url) ? url : undefined),
  };
}

interface ItemProps {
  item: ReferenceRecord;
  search: string;
}

export function ResultLinks({ item, search }: ItemProps) {
  const results = item.analyses ?? [];
  if (!results.length) return null;
  const params = new URLSearchParams(search);
  params.set("from", "references");
  params.set("selected", item.id);
  const href = (id: string) => "/reference-results/" + encodeURIComponent(id) + "?" + params;
  if (results.length === 1) return (
    <Link className="ref-result-link" href={href(results[0].id)} prefetch={false}>
      <ChartNoAxesCombined size={15} /> View result
    </Link>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger className="ref-result-link">
        <ChartNoAxesCombined size={15} /> {results.length} results <ChevronDown size={13} />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {results.map((run, index) => (
          <DropdownMenuItem key={run.id} asChild>
            <Link href={href(run.id)} prefetch={false}>
              {new Date(run.created_at).toLocaleString("ko-KR")} {index === 0 && " · 최신"}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function ReferencePreview({ item, search }: ItemProps) {
  const urls = media(item);
  const [hover, setHover] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!hover || open || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const timer = window.setTimeout(() => setPlaying(true), 280);
    return () => window.clearTimeout(timer);
  }, [hover, open]);

  const duration = Math.floor(item.duration_ms / 1000);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <button type="button" className="ref-thumb" aria-label={"Play " + item.title}
        onPointerEnter={(event) => { if (event.pointerType === "mouse") setHover(true); }}
        onPointerLeave={() => { setHover(false); setPlaying(false); }}
        onClick={() => { setPlaying(false); setHover(false); setOpen(true); }}>
        {item.thumbnail_url ? <span className="ref-cover" style={{ backgroundImage: "url(" + item.thumbnail_url + ")" }} /> : <Film size={24} />}
        {playing && !open && urls.preview && <video src={urls.preview} autoPlay loop muted playsInline onError={() => setPlaying(false)} />}
        <span className="ref-duration"><Play size={10} fill="currentColor" />{Math.floor(duration / 60)}:{String(duration % 60).padStart(2, "0")}</span>
      </button>
      {open && <DialogContent className="ref-preview-dialog" showCloseButton>
        <DialogTitle>{item.title}</DialogTitle>
        <DialogDescription>{item.creator}</DialogDescription>
        {urls.preview && !failed
          ? <video controls autoPlay playsInline src={urls.preview} poster={item.thumbnail_url} onError={() => setFailed(true)} />
          : <p role="status">미리보기를 재생할 수 없습니다.</p>}
        <footer>
          {urls.original && <Button asChild variant="secondary"><a href={urls.original} target="_blank" rel="noreferrer"><ExternalLink size={14} /> Open original</a></Button>}
          <ResultLinks item={item} search={search} />
        </footer>
      </DialogContent>}
    </Dialog>
  );
}
