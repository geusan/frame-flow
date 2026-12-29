import { useContext, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Check, FilePlus2, PanelsTopLeft } from "lucide-react";

import { StudioCanvases } from "@/components/studio-shell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { SearchField } from "@/components/shared/search-field";
import { frameflowApi, type CharacterRecord, type ArtifactLineageNode } from "@/lib/api";
import { characterDraft, type CharacterAction } from "./canvas-draft";
import { coverView, lookName, usesCharacter } from "./library-model";

export function CanvasPicker({ character, name, action, onClose }: {
  character: CharacterRecord; name: string; action: CharacterAction; onClose: () => void;
}) {
  const canvases = useContext(StudioCanvases);
  const [query, setQuery] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const router = useRouter();
  const purpose = action.kind === "review" ? "검수" : action.kind === "generation" ? action.review ? "생성 및 검수" : "생성" : "";
  const caption = [name, lookName(character), purpose].filter(Boolean).join(" · ");
  const cover = action.kind === "review" ? action.image.url : coverView(character)?.url ?? character.cover_url;
  const description = {
    character: "선택한 캔버스 초안에 캐릭터를 추가합니다.",
    lora: "캐릭터와 프롬프트를 LoRA 이미지 생성기에 연결합니다.",
    generation: `${coverView(character) ? "대표 사진과 " : ""}생성 프롬프트를 이미지 생성기에 연결합니다.${action.kind === "generation" && action.review ? " 이어서 결과를 검수합니다." : ""}`,
    review: "선택한 사진과 검수 기준을 이미지 분석에 연결합니다.",
  }[action.kind];
  const visible = canvases?.filter(canvas => canvas.name.toLowerCase().includes(query.trim().toLowerCase())) ?? [];
  const add = async () => {
    setBusy(true);
    setError("");
    try {
      const [definitions, ports, canvas, models] = await Promise.all([
        frameflowApi.listNodeDefinitions(), frameflowApi.listNodePortTypes(),
        target ? frameflowApi.getCanvas(target) : undefined,
        action.kind === "character" ? [] : frameflowApi.listModels(),
      ]);
      const document = characterDraft(character, action, canvas, definitions, ports, models);
      const saved = canvas ? await frameflowApi.saveCanvas(canvas.id, {
        name: canvas.name, document, expected_revision: canvas.revision, draft_contract: canvas.draft_contract, active_run_id: canvas.active_run_id,
      }) : await frameflowApi.createCanvas(caption.slice(0, 120), document);
      router.push(`/canvases/${encodeURIComponent(saved.id)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "캔버스에 추가하지 못했습니다.");
      setBusy(false);
    }
  };
  return <Dialog open onOpenChange={open => { if (!open && !busy) onClose(); }}>
    <DialogContent className="character-picker z-[103]" overlayClassName="z-[102]" showCloseButton={!busy}>
      <DialogTitle>캔버스에서 사용</DialogTitle>
      <DialogDescription>{description}{action.kind !== "character" && " 초안만 저장하며 캔버스에서 실행할 때 비용이 발생할 수 있습니다."}</DialogDescription>
      <div className="character-selection">{cover && <Image src={cover} width={48} height={54} alt="" unoptimized />}{caption}</div>
      <SearchField type="search" disabled={busy} value={query} aria-label="캔버스 검색" placeholder="캔버스 검색" onChange={e => { setQuery(e.target.value); setTarget(""); }} />
      <div className="character-targets">
        <button type="button" aria-pressed={!target} disabled={busy} onClick={() => setTarget("")}><FilePlus2 size={17} />새 캔버스{!target && <Check size={16} />}</button>
        {canvases === undefined && <p>캔버스를 불러오는 중…</p>}
        {canvases === null && <p role="alert">기존 캔버스를 불러오지 못했습니다.</p>}
        {canvases && !visible.length && <p>일치하는 캔버스가 없습니다.</p>}
        {visible.map(c => <button key={c.id} type="button" disabled={busy} aria-pressed={target === c.id} onClick={() => setTarget(c.id)}>
          <PanelsTopLeft size={16} /><span>{c.name}</span>{target === c.id && <Check size={16} />}
        </button>)}
      </div>
      {error && <p role="alert" className="character-error">{error}</p>}
      <Button variant="lime" disabled={busy} onClick={add}>{busy ? "추가하는 중…" : target ? "선택한 초안에 추가" : "새 캔버스에 추가"}</Button>
    </DialogContent>
  </Dialog>;
}

export function CharacterUsage({ character }: { character: CharacterRecord }) {
  const canvases = useContext(StudioCanvases);
  const [outputs, setOutputs] = useState<ArtifactLineageNode[]>();
  const [error, setError] = useState("");
  const used = canvases?.filter(canvas => usesCharacter(canvas, character));
  useEffect(() => {
    let active = true;
    frameflowApi.getArtifactLineage(character.id, "descendants").then(graph => {
      if (active) setOutputs(graph.nodes.filter(node => !node.is_root && ["Image","Video","FinalVideo","Audio","Model3D"].includes(node.type)).reverse());
    }).catch(err => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [character.id]);
  return <div className="character-section">
    <h3>캐릭터 또는 사진을 사용한 캔버스</h3>
    {canvases === null ? <p role="alert">캔버스를 불러오지 못했습니다.</p> : !used ? <p>불러오는 중…</p> : used.length ? used.map(canvas =>
      <Link key={canvas.id} className="character-usage-row" href={`/canvases/${encodeURIComponent(canvas.id)}`}><PanelsTopLeft size={17} />{canvas.name}<ArrowUpRight size={16} /></Link>
    ) : <p>연결된 캔버스가 없습니다.</p>}
    <h3>이 캐릭터로 생성한 결과</h3>
    {error ? <p role="alert">{error}</p> : !outputs ? <p>불러오는 중…</p> : outputs.length ? outputs.map(node =>
      <a className="character-usage-row" href={node.url} target="_blank" rel="noopener noreferrer" key={node.id}>
        {node.type === "Image" && <Image src={node.url} width={48} height={48} alt="" unoptimized />}
        <span>{node.derivation.title || node.filename}<small>{node.type} · {new Date(node.created_at).toLocaleString("ko-KR")}</small></span><ArrowUpRight size={16} />
      </a>
    ) : <p>생성된 미디어가 없습니다.</p>}
  </div>;
}
