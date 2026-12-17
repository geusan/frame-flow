"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { HeadTracker, front, type Angles } from "./head-motion";
import { headLibrary, defaults } from "./head-library";
import type { PuppetScene } from "./puppet-scene";
import type { HeadProfile } from "./head-profile";

export function useHeadRig(scene: RefObject<PuppetScene | null>, active: boolean, ready: boolean) {
  const [library,setLibrary] = useState(defaults);
  const [loaded,setLoaded] = useState(false);
  const [error,setError] = useState("");
  const [manual,setManual] = useState<Angles | null>(null);
  const [reading,setReading] = useState({ angles: front(), raw: front(), engine: "" });
  const current = useRef(library), tracker = useRef(new HeadTracker()), lastUi = useRef(0);
  const profile = library.profiles[library.selected];

  useEffect(() => {
    if (!active) return;
    let live = true;
    void headLibrary().then(saved => { if (live && saved) setLibrary(saved); })
      .catch(() => { if (live) setError("저장된 캐릭터를 읽을 수 없어 기본 캐릭터를 열었습니다."); })
      .finally(() => { if (live) setLoaded(true); });
    return () => { live = false; };
  }, [active]);
  useEffect(() => { current.current = library; }, [library]);
  useEffect(() => {
    if (!active || !ready || !loaded || !library.enabled) return;
    let live = true;
    void scene.current?.loadHead(profile.sheet).then(() => { if (live) setError(""); })
      .catch(() => { if (live) setError("방향별 시트를 열 수 없어 기존 원화를 표시합니다."); });
    return () => { live = false; };
  }, [scene,active,ready,loaded,profile.sheet,library.enabled]);

  const pose = useCallback((angles: Angles | null) => {
    tracker.current.manual = angles;
    setManual(angles);
  }, []);
  const reset = useCallback(() => { tracker.current.reset(); setManual(null); }, []);
  const receive = useCallback((matrix: number[] | undefined, now: number, index: number) => {
    if (active) tracker.current.receive(matrix,now,index);
  },[active]);
  const tick = useCallback((now: number, dt: number, body?: Angles) => {
    if (!active) return;
    const state = current.current, head = state.profiles[state.selected];
    const tracked = tracker.current.tick(now,dt,head.axes);
    const angles = body && !tracker.current.manual ? body : tracked;
    scene.current?.setHeadFrame(state.enabled ? head : null,angles,dt);
    if (now-lastUi.current > 110) {
      lastUi.current = now;
      setReading({ angles, raw: tracker.current.raw, engine: scene.current?.headEngine ?? "" });
    }
  },[active,scene]);

  const update = (p: HeadProfile) => setLibrary(l => ({
    ...l, profiles: l.profiles.map((item,i) => i===l.selected ? p : item),
  }));
  const add = (p: HeadProfile) => setLibrary(l => ({
    enabled: true, selected: l.profiles.length, profiles: [...l.profiles,p],
  }));
  const save = useCallback(async () => {
    if (active && loaded) await headLibrary(library);
  }, [active,loaded,library]);
  return { active, loaded, library, setLibrary, profile, update, add, reading, error, tick,
    manual, pose, reset, receive, save };
}
