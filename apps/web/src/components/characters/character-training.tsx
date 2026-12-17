import { useState } from "react";
import { ArrowUpRight, LoaderCircle } from "lucide-react";
import Image from "next/image";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type CharacterRecord } from "@/lib/api";
import { trainingLabels, viewLabel } from "./library-model";

export function CharacterTraining({ character, onTraining, onUse }: {
  character: CharacterRecord;
  onTraining: (lora: CharacterRecord["lora"]) => void;
  onUse: () => void;
}) {
  const lora = character.lora;
  const status = lora?.status ?? "UNTRAINED";
  const images = [...character.images, ...character.reference_images ?? []];
  const [selected, setSelected] = useState(() => images.map(view => view.artifact_id));
  const [trigger, setTrigger] = useState(lora?.trigger_word || `char_${character.id.slice(-8)}`);
  const [steps, setSteps] = useState(1000);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function train() {
    setBusy(true);
    setError("");
    try {
      const state = await frameflowApi.startCharacterLoraTraining(character.id, {
        trigger_word: trigger, steps, image_artifact_ids: selected,
      });
      onTraining({ ...state, artifact_id: state.lora_artifact_id });
    } catch (err) {
      setError(err instanceof Error ? err.message : "학습을 시작하지 못했습니다.");
    } finally { setBusy(false); }
  }
  return <div className="character-section">
    <h3>LoRA · {trainingLabels[status]}</h3>
    {status === "READY" ? <>
      <p>학습한 모델을 연결한 캔버스에서 프롬프트를 입력해 이미지를 만들 수 있습니다.</p>
      <Button onClick={onUse}>이 LoRA로 이미지 만들기 <ArrowUpRight size={16} /></Button>
      <details><summary>학습 정보</summary>
        <label>트리거 단어<Input value={lora?.trigger_word ?? ""} readOnly onFocus={event => event.target.select()} /></label>
        <label>가중치 URL<Input value={lora?.weights_url ?? ""} readOnly onFocus={event => event.target.select()} /></label>
      </details>
    </> : ["IN_QUEUE", "IN_PROGRESS"].includes(status) ?
      <p role="status"><LoaderCircle className="spin" size={16} /> fal.ai에서 학습을 진행 중입니다. 창을 닫아도 학습이 계속됩니다.</p>
      : <>
        <p>참조 이미지는 학습 없이도 사용할 수 있습니다. 반복 생성에 사용할 FLUX.2 모델을 학습하려면 사진을 검토하세요.</p>
        <div className="training-count" role="status">선택 {selected.length}장 / 전체 {images.length}장 · 최소 4장, 권장 10장 이상</div>
        <fieldset disabled={busy}>
          {[character.images, character.reference_images ?? []].map((views, index) => !!views.length && <div key={index}>
            <h4>{index ? "원본 참조 사진" : "생성한 사진"}</h4>
            <div className="training-photos">{views.map((view, i) => <label key={view.artifact_id}>
              <Image src={view.url} alt="" width={132} height={158} unoptimized />
              <input type="checkbox" checked={selected.includes(view.artifact_id)} onChange={event => {
                setSelected(event.target.checked ? [...selected, view.artifact_id] : selected.filter(id => id !== view.artifact_id));
              }} />
              {viewLabel(view)}{index ? ` ${i + 1}` : ""}
            </label>)}</div>
          </div>)}
          <div className="character-row">
            <label>트리거 단어<Input value={trigger} maxLength={80} onChange={event => setTrigger(event.target.value.replace(/[^A-Za-z0-9_-]/g, ""))} /></label>
            <label>학습 횟수<NativeSelect value={steps} onChange={event => setSteps(Number(event.target.value))}>{[800,1000,1200].map(value => <option key={value}>{value}</option>)}</NativeSelect></label>
          </div>
        </fieldset>
        {trigger.length < 2 && <p>트리거 단어는 영문, 숫자, 밑줄, 하이픈으로 2자 이상 입력하세요.</p>}
        <p>선택한 사진만 fal.ai로 전송하며, 학습 비용이 발생합니다.</p>
        {(error || lora?.error) && <div role="alert" className="character-error">{error || lora?.error}</div>}
        <Button disabled={busy || selected.length < 4 || trigger.length < 2} onClick={train}>
          {busy ? "학습 요청 중…" : `사진 ${selected.length}장으로 유료 학습 시작`}
        </Button>
      </>}
  </div>;
}
