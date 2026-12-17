"use client";

import { useState } from "react";
import { FileAudio, GitBranch, Layers, Play, SlidersHorizontal, Star } from "lucide-react";
import type { AssetLibraryItem } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { extentLabel, mediaTimestamp, ROLE_LABELS } from "./library-model";
import styles from "./library.module.css";

export function AssetLibraryCard({ asset, selected, busy, onSelect, onOpen, onManage, onPrefer, onStack }: {
  asset: AssetLibraryItem;
  selected: boolean;
  busy: boolean;
  onSelect: () => void;
  onOpen: () => void;
  onManage: () => void;
  onPrefer: () => void;
  onStack: () => void;
}) {
  const [duration, setDuration] = useState(0);
  const audio = asset.type === "Audio";
  const image = asset.type === "Image";
  const seconds = asset.duration_ms / 1000 || duration;
  return <article className={`${styles.card} ${selected ? styles.selectedCard : ""}`}>
    <div className={`${styles.preview} ${audio ? styles.audioPreview : ""}`}>
      <button type="button" className={styles.openPreview} onClick={onOpen} aria-label={`${asset.title} ${image ? "미리보기" : "재생"}`}>
        {image
          // eslint-disable-next-line @next/next/no-img-element
          ? <img src={asset.url} alt={asset.title} loading="lazy" />
          : audio ? <FileAudio size={40} strokeWidth={1.4} />
            : <><video src={asset.url} preload="metadata" muted playsInline onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} /><span className={styles.play}><Play size={22} fill="currentColor" /></span></>}
      </button>
      <label className={styles.selectAsset}><input type="checkbox" checked={selected} onChange={onSelect} disabled={busy} aria-label={`${asset.title} 선택`} /></label>
      <button type="button" className={`${styles.prefer} ${asset.preferred ? styles.preferred : ""}`} aria-label={`${asset.title} 대표 ${asset.preferred ? "해제" : "선택"}`} title={asset.preferred ? "대표 선택 해제" : "대표로 선택"} aria-pressed={asset.preferred} disabled={busy} onClick={onPrefer}><Star size={17} fill={asset.preferred ? "currentColor" : "none"} /></button>
      {seconds > 0 && Number.isFinite(seconds) && <span className={styles.duration}>{mediaTimestamp(seconds)}</span>}
    </div>
    <div className={styles.cardBody}>
      <div className={styles.badges}>
        <span className={asset.role === "result" ? styles.resultBadge : styles.badge}>{ROLE_LABELS[asset.role]}</span>
        {asset.extent !== "unknown" && <span className={styles.badge}>{extentLabel(asset.extent, image)}</span>}
        {asset.preferred && <span className={styles.preferredLabel}>대표 선택</span>}
        {asset.archived && <span className={styles.badge}>보관됨</span>}
      </div>
      <button type="button" className={styles.assetTitle} title={asset.title} onClick={onOpen}>{asset.title}</button>
      <div className={styles.cardMeta}>
        {asset.start_seconds !== null && <span>{mediaTimestamp(asset.start_seconds)}{asset.extent === "segment" && seconds > 0 ? `–${mediaTimestamp(asset.start_seconds + seconds)}` : " 지점"}</span>}
        <time dateTime={asset.created_at}>{new Date(asset.created_at).toLocaleDateString("ko-KR")}</time>
        {asset.collections[0] && <span title={asset.collections.map((collection) => collection.name).join(", ")}>{asset.collections[0].name}{asset.collections.length > 1 ? ` +${asset.collections.length - 1}` : ""}</span>}
      </div>
      {audio && <audio controls preload="none" src={asset.url} aria-label={`${asset.title} 미리듣기`} onLoadedMetadata={(event) => setDuration(event.currentTarget.duration)} />}
      {asset.tags.length > 0 && <div className={styles.tags}>{asset.tags.slice(0, 3).map((tag) => <span key={tag}>#{tag}</span>)}{asset.tags.length > 3 && <span>+{asset.tags.length - 3}</span>}</div>}
      <div className={styles.cardActions}>
        <div>{asset.stack_id && <Button variant="ghost" size="sm" onClick={onStack}><Layers size={13} /> {asset.stack_kind === "versions" ? "버전" : "후보"} {asset.stack_size}개</Button>}
          {asset.parent_count + asset.child_count > 0 && <Button variant="ghost" size="sm" onClick={onManage} title="사용한 소재와 파생 결과 보기"><GitBranch size={13} /> 관련 {asset.parent_count + asset.child_count}</Button>}</div>
        <Button variant="ghost" size="sm" onClick={onManage} aria-label={`${asset.title} 정리`}><SlidersHorizontal size={13} /> 정리</Button>
      </div>
    </div>
  </article>;
}
