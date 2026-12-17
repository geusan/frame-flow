"use client";
import { useRef, useState, type PointerEvent } from "react";
import { browSpline, freshBrowDetail, type BrowControl, type BrowSide } from "./brow-detail";
import type { EyePair } from "./eye-fit";
import type { useFaceRigController } from "./face-rig-controller";
import styles from "./face-rig-panel.module.css";

type Drag = { id: number; index: number; start: DOMPoint; control: BrowControl };
const snapped = (value:number,limit:number) => Math.max(-limit,Math.min(limit,Math.round(value*20)/20));
const arrows: Record<string,number[]> = {
  ArrowLeft:[-1,0], ArrowRight:[1,0], ArrowUp:[0,-1], ArrowDown:[0,1],
};

export function BrowDetailPanel({face,eyes}:{face:ReturnType<typeof useFaceRigController>;eyes:EyePair}) {
  const [side,setSide]=useState<BrowSide>("left"), [index,setIndex]=useState(4);
  const drag=useRef<Drag|null>(null);
  const svg=useRef<SVGSVGElement>(null);
  const controls=face.browDetail[side], p=controls[index];
  const {brow,curves}=eyes[side], placement=eyes.layout[side];
  const [cx,cy]=eyes.neutral[`${side}BrowMid`];
  const update=(i:number,patch:Partial<BrowControl>)=>face.setBrowDetail(prev=>({
    ...prev,[side]:prev[side].map((v,j)=>j===i?{...v,...patch}:v),
  }));
  const local=(e:PointerEvent)=>{
    const matrix=svg.current?.getScreenCTM();
    return matrix && new DOMPoint(e.clientX,e.clientY).matrixTransform(matrix.inverse());
  };
  const position=(x:number,y:number)=>({x:snapped(x,1.5),y:snapped(y,5)});
  const mirror=side==="right";
  return <details open>
    <summary>눈썹 정밀 제어점 · 좌우 각 9개</summary>
    <p>1번은 눈썹 안쪽, 9번은 바깥쪽입니다. 눈꺼풀과의 간격을 보며 점을 끌거나 화살표 키로 0.05씩 조절하세요. Shift를 누르면 0.5씩 움직입니다.</p>
    <label>편집할 눈썹<select aria-label="정밀 눈썹 좌우" value={side} onChange={e=>setSide(e.target.value as BrowSide)}>
      <option value="left">왼쪽 눈썹</option><option value="right">오른쪽 눈썹</option>
    </select></label>
    <svg ref={svg} viewBox={`${cx-31} ${cy-21} 62 72`} aria-label="눈썹 9개 제어점"
      className={styles.editor} style={{aspectRatio:"62/72",maxHeight:276,background:"#f2e5d7"}}
      onPointerMove={e=>{
        const d=drag.current;
        if (!d || d.id!==e.pointerId) return;
        const here=local(e);
        if (here) update(d.index,position(d.control.x+here.x-d.start.x,d.control.y+here.y-d.start.y));
      }}
      onLostPointerCapture={()=>{drag.current=null;}}>
      <g transform={`translate(${placement.x+(mirror?placement.width:0)} ${placement.y}) scale(${(mirror?-1:1)*placement.width/1000} ${placement.height/600})`}>
        <path d={browSpline(curves.upper)+browSpline([...curves.lower].reverse(),false)+"Z"} fill="#fffaf5" stroke="#977567" strokeWidth={6}/>
        <path d={browSpline(curves.upper)} fill="none" stroke="#504138" strokeWidth={22} strokeLinecap="round"/>
      </g>
      <path d={browSpline(brow)} fill="none" stroke="#795799" strokeWidth={.55}/>
      {brow.map(([x,y],i)=><g key={i}>
        <circle role="button" tabIndex={0} aria-label={`눈썹 제어점 ${i+1}`} aria-pressed={index===i}
          cx={x} cy={y} r={index===i?1.55:1.15} fill={index===i?"#c6731c":"#795799"}
          stroke="transparent" strokeWidth={1.8} paintOrder="stroke" onClick={()=>setIndex(i)}
          onPointerDown={e=>{
            const start=local(e);
            if (!start || !e.isPrimary || e.button!==0) return;
            e.currentTarget.setPointerCapture(e.pointerId);
            setIndex(i);
            drag.current={id:e.pointerId,index:i,start,control:controls[i]};
          }}
          onKeyDown={e=>{
            if(e.key==="Enter" || e.key===" "){ e.preventDefault();setIndex(i);return; }
            const delta=arrows[e.key];
            if(!delta)return;
            e.preventDefault();setIndex(i);
            const step=e.shiftKey ? .5 : .05;
            update(i,position(controls[i].x+delta[0]*step,controls[i].y+delta[1]*step));
          }}/>
        <text x={x} y={y-2.75} textAnchor="middle" fontSize={2.8} fill="#604576" pointerEvents="none">{i+1}</text>
      </g>)}
    </svg>
    <label>제어점<select aria-label="눈썹 세부 제어점" value={index} onChange={e=>setIndex(Number(e.target.value))}>
      {controls.map((_,i)=><option value={i} key={i}>{i+1}{i===0?" · 안쪽":i===4?" · 중앙":i===8?" · 바깥쪽":""}</option>)}
    </select></label>
    {([["x","좌우 위치",-1.5,1.5],["y","상하 위치",-5,5],["gain","표정 반응 배율",0,2]] as const).map(([key,label,min,max])=>
      <label key={key}>{label} · {p[key].toFixed(2)}
        <input aria-label={`눈썹 제어점 ${label}`} type="range" min={min} max={max} step={.05} value={p[key]}
          onChange={e=>update(index,{[key]:e.target.valueAsNumber})}/>
      </label>)}
    <div className={styles.actions}>
      <button type="button" onClick={()=>update(index,{x:0,y:0,gain:1})}>선택 점 초기화</button>
      <button type="button" onClick={()=>face.setBrowDetail({...face.browDetail,[side]:freshBrowDetail()[side]})}>이 눈썹 초기화</button>
    </div>
    <p>제어점은 모든 캐릭터에 공통으로 적용됩니다. 얼굴 리그 저장으로 보관하세요.</p>
  </details>;
}
