import type { CharacterPoseRecord, PoseSettings, frameflowApi } from "@/lib/api";
import type { Dimensions } from "./measurements";
import { normalizePose, type Pose } from "./pose";
import type { Framing } from "./viewport";

export type CurrentPose = {
  pose: Pose; aspect: string; scene: string; preset: string; framing: Framing; dimensions: Dimensions;
};

export function poseSettings(value: CurrentPose, name: string): PoseSettings {
  const { aspect, preset, scene, framing } = value;
  return {
    name: name.trim() || preset || "직접 만든 포즈", aspect, preset, scene,
    projection: Array.isArray(framing) ? "orthographic" : "perspective",
    framing: Array.isArray(framing) ? framing : framing.perspective,
  };
}

export function savedFrame(doc: PoseSettings): Framing {
  return doc.projection === "perspective" ? { perspective: doc.framing } : doc.framing;
}

export function sameDimensions(current: Dimensions, saved: Record<string, number>) {
  return Object.entries(current).every(([k, n]) => saved[k] === n)
    && Object.keys(saved).every(k => Object.hasOwn(current, k));
}

// OrbitControls can introduce sub-pixel rounding errors on restoration.
// Never reuse a preview after changing the mannequin, pose, camera or crop.
export function matchingPose(records: CharacterPoseRecord[], current: CurrentPose, settings: PoseSettings, explicit: boolean) {
  const angles = JSON.stringify(normalizePose(current.pose));
  return records.find(({ document: doc }) =>
    (!explicit || (doc.name === settings.name && doc.scene === settings.scene))
    && doc.aspect === settings.aspect && doc.projection === settings.projection
    && doc.framing.length === settings.framing.length
    && doc.framing.every((v, i) => Math.abs(v - settings.framing[i]) < 1e-8)
    && sameDimensions(current.dimensions, doc.dimensions)
    && JSON.stringify(normalizePose(doc.pose)) === angles);
}

export async function storePose(api: Pick<typeof frameflowApi, "saveCharacterPose">, id: string,
  settings: PoseSettings, stage: { capture(): Promise<File>; poseFile(): Promise<File> }) {
  // Both calls snapshot the viewport synchronously before their first await.
  const [png, glb] = await Promise.all([stage.capture(), stage.poseFile()]);
  return api.saveCharacterPose(id, settings, png, glb);
}
