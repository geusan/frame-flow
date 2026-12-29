import { useRef, useState } from "react";
import { CircleCheck, CloudUpload, ExternalLink, Settings } from "lucide-react";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { MetadataFields } from "./metadata-fields";
import { NativeSelect } from "@/components/ui/native-select";
import { VideoPlayer } from "@/components/ui/video-player";
import { useSelectedLibraryAsset } from "@/lib/use-library-page";
import type { ArtifactListItem } from "@/lib/api";
import { youtubeApi } from "./api";
import { canUpload, VideoLibrary } from "./library";
import { channelLabel, message, privacyLabels, uploadError, watchUrl, type ConnectedChannel, type VideoInfo } from "./model";
import styles from "./youtube.module.css";

type Props = {
  active: boolean; channel?: ConnectedChannel | null; assetId?: string; blocked: boolean;
  onSelect: (id?: string) => void; onSettings: () => void;
  onManage: () => void; onUploading: (value: boolean) => void;
};

export function Publish(props: Props) {
  const { assetId, onSelect, active } = props;
  const [folderId, setFolderId] = useState("");
  const { asset, error } = useSelectedLibraryAsset(assetId);
  if (!assetId) return active ? <VideoLibrary onSelect={onSelect} folderId={folderId} onFolderChange={setFolderId} /> : null;
  if (error || (asset && !canUpload(asset))) return <div className={styles.empty}>
    <p role="alert">{error || "직접 제작한 영상이나 업로드한 동영상 파일을 선택해 주세요."}</p>
    <Button variant="secondary" onClick={() => onSelect()}>다른 영상 선택</Button>
  </div>;
  if (!asset) return <p role="status">영상을 불러오는 중…</p>;
  return <UploadForm key={asset.id} {...props} asset={asset} />;
}

function UploadForm({ active, channel, asset, onSelect, onSettings, onManage, onUploading, blocked }: Props & { asset: ArtifactListItem }) {
  const [destination, setDestination] = useState(channel?.id);
  const [info, setInfo] = useState<VideoInfo>({ title: "", description: "", privacy: "private" });
  const { title, description, privacy } = info;
  const [kids, setKids] = useState("");
  const [synthetic, setSynthetic] = useState("");
  const [rights, setRights] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Awaited<ReturnType<typeof youtubeApi.upload>>>();
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  if (destination !== channel?.id) {
    setDestination(channel?.id);
    setInfo({ ...info, privacy: "private" });
    setRights(false);
    setError("");
    setResult(undefined);
  }
  const payload = {
    channel_id: channel?.id ?? "", artifact_id: asset.id, title, description, privacy,
    made_for_kids: kids === "yes", synthetic: synthetic === "yes", rights_confirmed: rights,
  };
  const issue = uploadError(payload);
  const incomplete = blocked || !!issue || !channel || !kids || !synthetic || !rights;

  async function upload() {
    if (lock.current || incomplete || result) return;
    lock.current = true;
    setBusy(true);
    onUploading(true);
    setError("");
    try { setResult(await youtubeApi.upload(payload)); }
    catch (cause) { setError(message(cause)); }
    finally { lock.current = false; setBusy(false); onUploading(false); }
  }

  return <div className={styles.columns}>
    <section className={styles.panel}>
      <div className={styles.heading}>
        <h2>영상 미리보기</h2>
        <Button size="sm" variant="secondary" disabled={busy} onClick={() => onSelect()}>다른 영상 선택</Button>
      </div>
      <div className={styles.player}>{active && <VideoPlayer src={asset.url} mimeType={asset.content_type} title={asset.filename} />}</div>
      <small>{asset.filename} · {(asset.size_bytes / 1048576).toFixed(1)} MB</small>
    </section>
    {result ? <section className={styles.panel} role="status">
      <h2 className={styles.row}><CircleCheck size={20} />YouTube 업로드 완료</h2>
      <p>{title} · {result.privacy ? privacyLabels[result.privacy] : "공개 범위 확인 필요"}</p>
      <Button className={styles.primary} asChild><a href={watchUrl(result.id)} target="_blank" rel="noreferrer">YouTube에서 보기 <ExternalLink size={14} /></a></Button>
    </section> : !channel ? <section className={styles.panel}>
      <h2>업로드할 채널이 없습니다</h2>
      <p>설정에서 계정을 연결하면 이 영상의 업로드 준비를 이어갈 수 있습니다.</p>
      <Button className={styles.primary} onClick={onSettings}><Settings size={15} />YouTube 계정 설정</Button>
    </section> : <fieldset className={styles.panel} disabled={busy}>
      <div className={styles.heading}>
        <div><h2>업로드 대상 · {channel.title}</h2><small>{channel.handle || channel.id}</small></div>
        <Button variant="secondary" size="sm" onClick={onManage} disabled={blocked}>채널 변경</Button>
      </div>
      <MetadataFields info={info} onChange={setInfo} />
      <label>아동용 영상인가요?
        <NativeSelect value={kids} onChange={e => setKids(e.target.value)}>
          <option value="">선택하세요</option><option value="yes">예, 아동용입니다</option><option value="no">아니요, 아동용이 아닙니다</option>
        </NativeSelect>
      </label>
      <label>사실적으로 보이는 변형 또는 합성 콘텐츠가 있나요?
        <NativeSelect value={synthetic} onChange={e => setSynthetic(e.target.value)}>
          <option value="">선택하세요</option><option value="yes">예</option><option value="no">아니요</option>
        </NativeSelect>
      </label>
      <label className={styles.check}><Checkbox checked={rights} onCheckedChange={checked => setRights(checked === true)} />
        영상과 음원을 YouTube에 올릴 권한이 있습니다.</label>
      <small>구독자 알림은 보내지 않습니다. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube 서비스 약관</a>을 확인하세요.</small>
      {title && issue && <p className={styles.error}>{issue}</p>}
      {error && <p className={styles.error} role="alert">{error} <a href="https://studio.youtube.com" target="_blank" rel="noreferrer">YouTube Studio 확인</a></p>}
      <ConfirmAction key={channel.id} title="YouTube에 업로드할까요?" description={`‘${title}’ 영상을 ${channelLabel(channel)} 채널에 ${privacyLabels[privacy]}로 올립니다.`}
        confirmLabel="업로드" onConfirm={upload} trigger={<Button className={styles.primary} size="lg" disabled={busy || incomplete}><CloudUpload size={16} />{busy ? "업로드 중…" : "YouTube에 업로드"}</Button>} />
    </fieldset>}
  </div>;
}
