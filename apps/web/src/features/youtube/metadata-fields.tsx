import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { privacyLabels, type Privacy, type VideoInfo } from "./model";

type Props = { info: VideoInfo; onChange: (info: VideoInfo) => void; scheduled?: string };

export function MetadataFields({ info, onChange, scheduled }: Props) {
  return <>
    <label>제목
      <Input maxLength={100} placeholder="영상 제목" value={info.title} onChange={e => onChange({ ...info, title: e.target.value })} />
    </label>
    <label>설명
      <Textarea value={info.description} onChange={e => onChange({ ...info, description: e.target.value })} placeholder="영상 소개와 크레딧" rows={4} />
      <small>{new TextEncoder().encode(info.description).length.toLocaleString("ko-KR")} / 5,000 바이트</small>
    </label>
    <label>공개 범위
      <NativeSelect aria-label="공개 범위" disabled={!!scheduled} value={info.privacy} onChange={e => onChange({ ...info, privacy: e.target.value as Privacy })}>
        {Object.entries(privacyLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
      </NativeSelect>
    </label>
    {scheduled && <small>공개 예정일은 {new Date(scheduled).toLocaleString("ko-KR")}입니다. 예약은 YouTube Studio에서 변경하세요.</small>}
  </>;
}
