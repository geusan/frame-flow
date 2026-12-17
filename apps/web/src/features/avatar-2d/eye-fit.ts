import { browControls, type BrowDetail, type BrowSide } from "./brow-detail";
import { eyelidCurves, upperLidTravel, type EyelidRig } from "./eyelid-rig";
import type { characterEyes } from "./eye-layout";
import { binocularGaze } from "./eye-projection";
import { alignFaceFeatures, type FeatureAlignment } from "./feature-alignment";
import type { FacePoint, FacePoints, RigFaceValues } from "./face-rig";

export type EyeFit = { browGap: number; browFollow: number; lidFollow: number };
export const FREE_EYES: EyeFit = { browGap: 0, browFollow: 0, lidFollow: 0 };
export const defaultEyeFit = (): EyeFit => ({ browGap: -1.5, browFollow: .65, lidFollow: .8 });

// Work in the shared feature plate, before projection into any of the nine
// views. Follow sustained lid motion, not the transient closure of a blink.
export function solveEyePair(rest: FacePoints, animated: FacePoints, values: RigFaceValues,
  layout: ReturnType<typeof characterEyes>, alignment: FeatureAlignment, detail: BrowDetail,
  lids: EyelidRig, fit: EyeFit, referenceStyle: number) {
  const settings = { ...alignment, browTilt: alignment.browTilt - 2.5*referenceStyle };
  const neutral = alignFaceFeatures(rest,rest,layout,settings);
  const targets = alignFaceFeatures(rest,animated,layout,settings);
  const gaze = binocularGaze(values);
  const vertical = gaze.y*fit.lidFollow;
  function solve(side: BrowSide) {
    const suffix = side === "left" ? "Left" : "Right";
    const blink = values[`eyeBlink${suffix}`], wide = values[`eyeWide${suffix}`], squint = values[`eyeSquint${suffix}`];
    const curves = eyelidCurves(blink,wide,lids[side],squint,vertical);
    const travel = upperLidTravel(vertical,wide,squint)*layout[side].height/600;
    const baseline = browControls(neutral,neutral,side,detail);
    const brow = browControls(targets,neutral,side,detail).map(([x,y],i):FacePoint => {
      const gain = detail[side][i].gain;
      const lift = baseline[i][1]-y;
      // Compress only large deviations from the resting distance. Keep the
      // artist's local offsets and leave pinned (zero gain) points still.
      const motion = travel*(.45+.55*Math.sin(i*Math.PI/8))*Math.min(1,gain);
      const delta = lift+motion;
      const correction = delta-6*Math.tanh(delta/6);
      return [x,y-fit.browGap+fit.browFollow*(correction+.4*motion)];
    });
    return { curves, brow, blink };
  }
  return { left: solve("left"), right: solve("right"), gaze, targets, neutral, layout };
}
export type EyePair = ReturnType<typeof solveEyePair>;
