"use client";
import { useId, useRef, useState } from "react";
import { Download, Save, Upload } from "lucide-react";
import { AXES, LIMIT, MOVING, PART_LABELS, front, type Axis, type MovingPart } from "./head-motion";
import { CELL, KEYS, MARKS, TILE_NAMES, LENGTH_RANGE, WIDTH_RANGE, faceProportions, parseHead, preset, type HeadProfile, type Mark, type Pair, type Tile } from "./head-profile";
import { defaultEyeFit } from "./eye-fit";
import { PARTS, PARTS_URL, loadFaceParts } from "./face-parts";
import { imageData, replaceTile } from "./head-library";
import type { useFaceRigController } from "./face-rig-controller";
import styles from "./head-panel.module.css";

type Face = ReturnType<typeof useFaceRigController>;
const PART_LABEL = { reference:"눈 원화", iris:"홍채", lash:"윗속눈썹", brow:"눈썹", closed:"감은 눈", nose:"코", lips:"다문 입", smile:"웃는 입", round:"둥근 입" };

async function exportPart(key: keyof typeof PARTS) {
  const image = await loadFaceParts();
  const [x,y,w,h] = PARTS[key];
  const canvas = document.createElement("canvas");
  canvas.width=w; canvas.height=h;
  canvas.getContext("2d")!.drawImage(image,x,y,w,h,0,0,w,h);
  const a=document.createElement("a");
  a.href=canvas.toDataURL("image/png");
  a.download="face-"+key+".png";
  a.click();
  return PART_LABEL[key]+" 부품을 PNG로 내보냈습니다.";
}

const LABEL = { yaw: "좌우", pitch: "상하", roll: "기울기" };
const ARROW = ["↖","↑","↗","←","◎","→","↙","↓","↘"];
const direction = (i: number) => ({ yaw: (i%3-1)*LIMIT.yaw, pitch: (Math.floor(i/3)-1)*LIMIT.pitch, roll: 0 });
const limit = (n: number, max: number, min = -max) => Math.max(min, Math.min(max, n));
const color = (key: Mark) => key.startsWith("eye") ? "#50c9e7" : key==="mouth" ? "#f89b55" : MOVING.some(p=>p===key) ? "#cf94fa" : "#fff";
function Slider({ name, min, max, step=1, value, set, unit="" }: {
  name: string; min: number; max: number; step?: number; value: number; set: (n: number) => void; unit?: string;
}) {
  return <label>{name}<output>{Number(value.toFixed(step<.1?2:1))}{unit}</output>
    <input type="range" aria-label={name} min={min} max={max} step={step} value={value} onChange={e=>set(e.target.valueAsNumber)}/>
  </label>;
}

function TileEditor({ tile, profile, select, change }: {
  tile: number; profile: HeadProfile; select: (i: number) => void; change: (v: Tile) => void;
}) {
  const [key,choose] = useState<Mark>("eyeL");
  const drag = useRef<Mark | null>(null);
  const t = profile.tiles[tile], point = t.points[key];
  const move = (k: Mark, x: number, y: number) => {
    const points = { ...t.points, [k]: [limit(x,CELL,0),limit(y,CELL,0)] as Pair };
    if (points.eyeL[0] >= points.eyeR[0] || points.mouth[1] <= Math.max(points.eyeL[1],points.eyeR[1])) return;
    change({ ...t, points });
  };
  return <>
    <p>방향을 고른 후 원화 위의 점을 드래그하세요. 좌우는 화면 기준입니다. 화살표 키로 0.25px씩 조정할 수 있습니다.</p>
    <label>편집 방향<select value={tile} onChange={e=>select(Number(e.target.value))}>
      {TILE_NAMES.map((name,i)=><option key={name} value={i}>{name}</option>)}
    </select></label>
    <svg className={styles.editor} viewBox={`0 0 ${CELL} ${CELL}`} aria-label="방향별 머리 기준점"
      onPointerMove={e=>{
        if (!drag.current) return;
        const r=e.currentTarget.getBoundingClientRect();
        move(drag.current,(e.clientX-r.left)*CELL/r.width,(e.clientY-r.top)*CELL/r.height);
      }} onPointerUp={()=>{drag.current=null;}} onPointerCancel={()=>{drag.current=null;}}>
      <image href={profile.sheet} x={-tile%3*CELL} y={-Math.floor(tile/3)*CELL} width={3*CELL} height={3*CELL}/>
      {KEYS.map(k=><circle key={k} role="button" aria-label={MARKS[k]} tabIndex={0} cx={t.points[k][0]} cy={t.points[k][1]}
        r={k===key?8:5.5} fill={k===key?"#ffd26a":color(k)} stroke="#514069" strokeWidth={2}
        onPointerDown={e=>{e.preventDefault();e.currentTarget.setPointerCapture(e.pointerId);drag.current=k;choose(k);}}
        onKeyDown={e=>{
          const delta={ ArrowUp:[0,-1],ArrowDown:[0,1],ArrowLeft:[-1,0],ArrowRight:[1,0] }[e.key];
          if (!delta) return;
          e.preventDefault();choose(k);const d=e.shiftKey?1:.25;
          move(k,t.points[k][0]+delta[0]*d,t.points[k][1]+delta[1]*d);
        }}><title>{MARKS[k]}</title></circle>)}
    </svg>
    <label>머리 기준점<select value={key} onChange={e=>choose(e.target.value as Mark)}>
      {KEYS.map(k=><option value={k} key={k}>{MARKS[k]}</option>)}
    </select></label>
    <div className={styles.fields}>{["X","Y"].map((axis,i)=><label key={axis}>{axis}
      <input aria-label={"머리 기준점 "+axis} type="number" step=".25" value={Number(point[i].toFixed(2))}
        onChange={e=>{const p:Pair=[...point];p[i]=Number(e.target.value);move(key,...p);}}/>
    </label>)}</div>
    {["X","Y"].map((axis,i)=><Slider key={axis} name={"이 방향 원화 이동 "+axis} min={-100} max={100} value={t.offset[i]}
      set={n=>{const offset:Pair=[...t.offset];offset[i]=n;change({...t,offset});}}/>)}
  </>;
}

export function HeadPanel({ face }: { face: Face }) {
  const { head } = face;
  const clipPrefix = useId();
  const { library, profile: p, update, manual, reading } = head;
  const [axis,setAxis] = useState<Axis>("yaw"), [part,setPart] = useState<MovingPart>("hairL");
  const [tile,setTile] = useState(4), [note,setNote] = useState(""), [busy,setBusy] = useState(false);
  const response = p.axes[axis], spring = p.parts[part];
  const run = async (task: () => Promise<string>) => {
    setBusy(true);setNote("");
    try { setNote(await task()); }
    catch (e) { setNote(e instanceof Error ? e.message : "캐릭터 파일을 확인해 주세요."); }
    finally { setBusy(false); }
  };
  const activate = () => {
    if (face.mode==="reference") face.setMode("live");
    if (!face.eyeAppearance.enabled) face.setEyeAppearance({...face.eyeAppearance,enabled:true});
    if (!library.enabled) head.setLibrary(l=>({...l,enabled:true}));
  };
  const select = (i: number) => { activate(); setTile(i);head.pose(direction(i)); };
  const load = async (file: File) => {
    if (file.size > 17000000) throw new Error("캐릭터 파일은 17MB 이하여야 합니다.");
    const next = file.name.toLowerCase().endsWith(".json") ? parseHead(JSON.parse(await file.text()))
      : { ...p, name: file.name.replace(/\.[^.]+$/,"").slice(0,32) || "새 캐릭터", sheet: await imageData(file) };
    const { decodeSheet } = await import("./head-surface");
    await decodeSheet(next.sheet);
    activate();head.add(next);head.pose(null);setTile(4);
    return "캐릭터를 추가했습니다. 기준점을 맞춘 뒤 저장하세요.";
  };
  const changeTile = async (file: File) => {
    const sheet = await replaceTile(p.sheet,tile,file);
    const { decodeSheet } = await import("./head-surface");
    await decodeSheet(sheet);
    // An imported replacement is always a new draft, never a destructive edit.
    head.add({...p, name:p.name.slice(0,28)+" 복사",sheet});
    select(tile);
    return TILE_NAMES[tile]+" 그림을 교체한 사본을 추가했습니다.";
  };
  const download = async () => {
    const sheet = p.sheet.startsWith("data:") ? p.sheet : await imageData(await (await fetch(p.sheet)).blob());
    const url = URL.createObjectURL(new Blob([JSON.stringify(parseHead({...p,sheet}))],{type:"application/json"}));
    const a = document.createElement("a");a.href=url;a.download=p.name+"-head.json";a.click();
    setTimeout(()=>URL.revokeObjectURL(url),2000);
    return "시트와 각도별 설정을 내보냈습니다.";
  };
  const visible = library.enabled && face.mode!=="reference" && face.eyeAppearance.enabled;
  return <section className={styles.box} aria-label="머리 각도">
    <div className={styles.heading}><strong>고개 움직임</strong><span>{reading.engine}</span></div>
    <div className={styles.row}>
      <select aria-label="머리 캐릭터" disabled={!head.loaded||busy} value={library.selected} onChange={e=>{
        const selected=Number(e.target.value);activate();head.setLibrary(l=>({...l,selected,enabled:true}));setNote("");
      }}>{library.profiles.map((item,i)=><option key={i} value={i}>{item.name}</option>)}</select>
      <button type="button" aria-pressed={visible} onClick={()=>visible?head.setLibrary(l=>({...l,enabled:false})):activate()}>{visible?"9방향 사용 중":"9방향 켜기"}</button>
    </div>
    {!visible && <p>기존 원화를 표시합니다. 9방향을 켜면 독립 눈 리그와 캐릭터 시트를 함께 사용합니다.</p>}
    <div className={styles.poses}>
      <div className={styles.pad}>{TILE_NAMES.map((name,i)=>{
        const target=direction(i);
        return <button key={name} type="button" title={name} aria-label={"고개 "+name}
          aria-pressed={!!manual&&manual.yaw===target.yaw&&manual.pitch===target.pitch}
          onClick={()=>select(i)}>{ARROW[i]}</button>;
      })}</div>
      <div>{AXES.map(k=><div key={k} className={styles.value}><span>{LABEL[k]}</span><output aria-label={"적용 "+LABEL[k]}>{reading.angles[k].toFixed(1)}°</output></div>)}
        <button type="button" className={styles.live} aria-pressed={manual===null&&visible} onClick={()=>{activate();head.pose(null);}}>웹캠 각도 복귀</button>
      </div>
    </div>
    <p>{manual?"수동 각도 유지 중 · 표정은 별도로 조정할 수 있어요.":"방향 버튼으로 미리 보세요. 정면은 무표정 보정과 함께 맞춥니다."}</p>
    <details><summary>얼굴형 · 코와 입 크기</summary>
      {([["faceLength","눈에서 턱까지 길이",LENGTH_RANGE],["cheekWidth","볼 너비",WIDTH_RANGE],
        ["jawWidth","턱 너비",WIDTH_RANGE],["referenceStyle","원화 눈매와 입매",[0,1]]] as const).map(([key,name,range])=>
        <Slider key={key} name={name} min={Math.round(range[0]*100)} max={Math.round(range[1]*100)} unit="%"
          value={p[key]*100} set={n=>update({...p,[key]:n/100})}/>)}
      <Slider name="코 크기" min={0} max={1.6} step={.01} unit="배" value={p.noseScale} set={n=>update({...p,noseScale:n})}/>
      <Slider name="입 크기" min={.5} max={1.5} step={.01} unit="배" value={p.mouthScale} set={n=>update({...p,mouthScale:n})}/>
      <p>길이와 너비는 머리 시트가 100% 기준입니다. 원화 눈매와 입매를 높이면 눈동자가 또렷해지고 눈썹과 다문 입이 부드러워집니다. 코를 0배로 두면 시트에 그려진 코가 보입니다.</p>
      <button type="button" onClick={()=>update({...p,...faceProportions(p.sheet)})}>얼굴 비율 기본값 복원</button>
    </details>
    <details><summary>눈썹·눈꺼풀 미세 조정</summary>
      <Slider name="눈썹과 눈 사이 간격" min={-4} max={4} step={.05} unit="px" value={p.eyeFit.browGap}
        set={v=>update({...p,eyeFit:{...p.eyeFit,browGap:v}})}/>
      {([["lidFollow","시선에 따른 눈꺼풀 이동"],["browFollow","눈썹과 눈꺼풀 연동"]] as const).map(([key,name])=>
        <Slider key={key} name={name} min={0} max={100} unit="%" value={p.eyeFit[key]*100}
          set={v=>update({...p,eyeFit:{...p.eyeFit,[key]:v/100}})}/>)}
      <p>간격을 줄이면 눈썹이 눈에 가까워집니다. 연동을 높이면 눈을 위아래로 움직일 때 눈썹이 덜 벌어집니다.</p>
      <div className={styles.row}>
        <button type="button" onClick={()=>{activate();face.clearTest();
          face.test("eyeLookDownLeft",.85);face.test("eyeLookDownRight",.85);
          face.test("browInnerUp",.95);}}>아래 보기 테스트</button>
        <button type="button" onClick={()=>{activate();face.setMode("live");head.pose(null);}}>웹캠으로 복귀</button>
      </div>
      <button type="button" onClick={()=>update({...p,eyeFit:defaultEyeFit()})}>눈 주변 설정 초기화</button>
    </details>
    <details><summary>원화 기반 얼굴 부품</summary>
      <p>부품을 누르면 투명 PNG로 저장됩니다. 눈 원화는 눈꺼풀 곡선과 시선의 기준입니다.</p>
      <div className={styles.parts}>
        {(Object.keys(PARTS) as (keyof typeof PARTS)[]).map(key=>
          <button key={key} type="button" aria-label={PART_LABEL[key]+" PNG 저장"} disabled={busy} onClick={()=>void run(()=>exportPart(key))}>
            <svg aria-hidden="true" viewBox={PARTS[key].join(" ")} preserveAspectRatio="xMidYMid meet">
              <defs><clipPath id={clipPrefix+key}>
                <rect x={PARTS[key][0]} y={PARTS[key][1]} width={PARTS[key][2]} height={PARTS[key][3]}/>
              </clipPath></defs>
              <image href={PARTS_URL} width={1254} height={1254} clipPath={"url(#"+clipPrefix+key+")"}/>
            </svg>
            {PART_LABEL[key]}
          </button>)}
      </div>
      <a href={PARTS_URL} download="face-parts-v2.png">얼굴 부품 시트 전체 내려받기</a>
      <Slider name="볼 홍조" min={0} max={2} step={.05} value={p.blush??1} set={n=>update({...p,blush:n})}/>
      <p>캐릭터별로 조절한 뒤 아래에서 저장하세요.</p>
    </details>
    <details><summary>각도 테스트 · 축별 감도</summary>
      {AXES.map(k=><Slider key={k} name={"수동 "+LABEL[k]} unit="°" min={-LIMIT[k]} max={LIMIT[k]} step={.5}
        value={(manual??reading.angles)[k]} set={n=>{activate();head.pose({...(manual??reading.angles),[k]:n});}}/>)}
      <button type="button" onClick={()=>{activate();head.pose(front());}}>각도 초기화</button>
      <label>추적 축<select value={axis} onChange={e=>setAxis(e.target.value as Axis)}>{AXES.map(k=><option key={k} value={k}>{LABEL[k]} · {k}</option>)}</select></label>
      <p>정면 대비 {reading.raw[axis].toFixed(1)}° → 적용 {reading.angles[axis].toFixed(1)}°</p>
      {([["gain","추적 강도",0,3,.05,""],["deadzone","미세 움직임 무시",0,8,.1,"°"],["limit","최대 각도",0,LIMIT[axis],1,"°"],["smoothing","떨림 완화",16,400,1,"ms"]] as const).map(([k,name,min,max,step,unit])=>
        <Slider key={k} {...{name,min,max,step,unit}} value={response[k]} set={v=>update({...p,axes:{...p.axes,[axis]:{...response,[k]:v}}})}/>)}
      <label><span><input type="checkbox" checked={response.invert} onChange={e=>update({...p,axes:{...p.axes,[axis]:{...response,invert:e.target.checked}}})}/> 이 축 방향 반전</span></label>
    </details>
    <details><summary>머리카락 · 귀 · 장식 관성</summary>
      <label>움직일 부위<select value={part} onChange={e=>setPart(e.target.value as MovingPart)}>{MOVING.map(k=><option key={k} value={k}>{PART_LABELS[k]}</option>)}</select></label>
      {([["strength","흔들림 크기",0,2],["frequency","복귀 속도 (Hz)",1,9],["damping","감쇠",.2,1.4]] as const).map(([k,name,min,max])=>
        <Slider key={k} {...{name,min,max}} step={.01} value={spring[k]} set={v=>update({...p,parts:{...p.parts,[part]:{...spring,[k]:v}}})}/>)}
      <p>흔들림을 0으로 두면 해당 부위를 고정합니다. 감쇠를 낮추면 움직임이 오래 남습니다.</p>
    </details>
    <details><summary>방향별 기준점 · 얼굴 배치</summary>
      <TileEditor tile={tile} select={select} profile={p} change={t=>{select(tile);update({...p,tiles:p.tiles.map((item,i)=>tile===i?t:item)});}}/>
      <label className={styles.file}><Upload size={13}/> {TILE_NAMES[tile]} 그림만 교체한 사본 만들기
        <input type="file" aria-label="한 방향 원화 교체" accept="image/png,image/webp" disabled={busy||!head.loaded}
          onChange={e=>{const file=e.target.files?.[0];e.target.value="";if(file)void run(()=>changeTile(file));}}/>
      </label>
      <strong>모든 방향에 적용</strong>
      <label>홍채 색<input type="color" value={p.irisColor} onChange={e=>update({...p,irisColor:e.target.value,irisTint:p.irisTint||1})}/></label>
      {(["X","Y"] as const).map((axis,i)=><Slider key={axis} name={"머리 위치 "+axis} min={-80} max={80} value={p.offset[i]}
        set={n=>{const offset:Pair=[...p.offset];offset[i]=n;update({...p,offset});}}/>)}
      {([["scale","머리 크기",.5,1.4],["irisTint","홍채 색 강도",0,1],["eyeScale","눈 크기",.5,1.5],["occlusion","앞머리 가림",0,1]] as const).map(([k,name,min,max])=>
        <Slider key={k} {...{name,min,max}} step={.01} value={p[k]} set={n=>update({...p,[k]:n})}/>)}
    </details>
    <details><summary>캐릭터 추가 · 내보내기</summary>
      <p>눈·눈썹·입을 비운 투명 머리 시트(PNG·WebP) 또는 내보낸 JSON을 추가하세요. 몸은 공통입니다. 새 시트는 지금 선택한 캐릭터의 기준점과 설정을 복사합니다.</p>
      <p>정사각형 시트는 위·정면·아래 3행, 화면 왼쪽·중앙·오른쪽 3열입니다. 고개 회전은 좌우 30°, 상하 20°입니다.</p>
      <a href={p.sheet} download={p.sheet.startsWith("data:image/webp")?"head-sheet.webp":"head-sheet.png"}>현재 3×3 시트 내려받기</a>
      <label>캐릭터 이름<input maxLength={32} value={p.name} onChange={e=>update({...p,name:e.target.value})}/></label>
      <div className={styles.row}>
        <label className={styles.file}><Upload size={13}/> 캐릭터 추가<input type="file" aria-label="캐릭터 시트 또는 JSON" accept="image/png,image/webp,.json" disabled={!head.loaded||busy} onChange={e=>{
          const file=e.target.files?.[0];e.target.value="";if(file)void run(()=>load(file));
        }}/></label>
        <button type="button" disabled={busy} onClick={()=>void run(download)}><Download size={13}/> JSON 내보내기</button>
      </div>
      {library.selected<2 && <button type="button" onClick={()=>update(preset(library.selected))}>이 캐릭터 기본값 복원</button>}
    </details>
    <button className={styles.save} disabled={busy||!head.loaded} type="button" onClick={()=>void run(async()=>{await head.save();return "이 브라우저에 캐릭터와 각도 설정을 저장했습니다.";})}><Save size={13}/> 캐릭터 · 각도 저장</button>
    {(head.error||note)&&<p role="status">{head.error||note}</p>}
  </section>;
}
