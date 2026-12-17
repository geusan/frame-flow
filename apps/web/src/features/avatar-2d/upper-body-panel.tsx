"use client";
import { useEffect, useRef, useState, type RefObject } from "react";
import { BodyTrackingSession } from "./tracking-session";
import { FOLLOW_DEFAULTS, UpperBodyRig, type FollowSettings } from "./upper-body";
import type { Pose, RigProfile } from "./rig";
import styles from "./face-rig-panel.module.css";

const controls = { lateral: "좌우 이동", lift: "위아래 이동", roll: "어깨 기울기", arms: "팔 움직임" };

export function UpperBodyPanel({ active, video, profile, onPose }: {
  active: boolean;
  video: RefObject<HTMLVideoElement | null>;
  profile: RefObject<RigProfile>;
  onPose: (pose?: Pose) => void;
}) {
  const [enabled, setEnabled] = useState(true);
  const [status, setStatus] = useState("");
  const [settings, setSettings] = useState(FOLLOW_DEFAULTS);
  const config = useRef(settings);
  const rig = useRef(new UpperBodyRig());
  const update = (next: FollowSettings) => { config.current = next; setSettings(next); };
  useEffect(() => {
    if (!active || !enabled || !video.current) return;
    const tracker = rig.current;
    tracker.reset();
    let last = -Infinity;
    const reader = new BodyTrackingSession(video.current, (frame, aspect) => {
      const now = performance.now();
      const result = tracker.solve(frame.pose,aspect,now,profile.current.anchors,config.current);
      if (!result) {
        if (now-last > 500) {
          onPose();
          setStatus("양쪽 어깨가 보이게 앉아 주세요.");
        }
        return;
      }
      last = now;
      onPose(result.pose);
      setStatus(result.calibrating ? "상체 중심 맞추는 중…" :
        `양쪽 어깨 추적 중 · 팔꿈치 ${result.elbows}/2 · 손목 ${result.wrists}/2`);
    }, (message,running) => {
      if (!running && !message.endsWith("…")) {
        onPose();
        setStatus("상체 추적 중단 · 얼굴 추적은 계속됩니다. 상체를 껐다 켜서 다시 연결하세요.");
      } else setStatus(message);
    },true);
    void reader.start();
    return () => { reader.stop(false); onPose(); };
  },[active,enabled,onPose,profile,video]);

  return <div role="group" aria-label="상체 리그">
    <div className={styles.actions}>
      <button type="button" aria-pressed={enabled} onClick={() => setEnabled(!enabled)}>
        상체 추적 {enabled ? "켜짐" : "꺼짐"}
      </button>
      <button type="button" disabled={!enabled || !active} onClick={() => {
        rig.current.reset(); onPose(); setStatus("상체 중심 맞추는 중…");
      }}>상체 중심 맞추기</button>
    </div>
    {enabled && <>
      <p role="status">{active ? status : "양쪽 어깨를 화면에 담으면 얼굴과 상체가 함께 움직입니다."}</p>
      <details>
        <summary>상체와 팔 감도</summary>
        <p>처음 잡힌 어깨 위치가 중심입니다. 팔꿈치와 손목은 화면에 보일 때만 따라갑니다.</p>
        {(Object.keys(controls) as (keyof FollowSettings)[]).map(key =>
          <label key={key}>{controls[key]}<span>{Math.round(settings[key]*100)}%</span>
            <input aria-label={controls[key]+" 감도"} type="range" min="0" max="2" step=".05"
              value={settings[key]} onChange={e => update({...settings,[key]:Number(e.target.value)})}/>
          </label>)}
        <button type="button" onClick={() => update(FOLLOW_DEFAULTS)}>상체 감도 초기화</button>
      </details>
    </>}
  </div>;
}
