import { add, angle, angleDelta, clamp, length, mix, neutralPose, rotate, sub,
  type Anchors, type Landmark, type Point } from "./rig";

export const FOLLOW_DEFAULTS = { lateral: 1, lift: 1, roll: 1, arms: .8 };
export type FollowSettings = typeof FOLLOW_DEFAULTS;
type Sample = { center: Point; span: number; roll: number };

const deadband = (v: number, tolerance: number) => Math.sign(v)*Math.max(0,Math.abs(v)-tolerance);

function visible(p?: Landmark) {
  return !!p && p.every(Number.isFinite) && p[3] >= .55 &&
    p[0] >= 0 && p[0] <= 1 && p[1] >= 0 && p[1] <= 1;
}

// The seated rig measures changes in shoulder widths. Hips, which are often
// outside a laptop camera's frame, never contribute to the reference pose.
export class UpperBodyRig {
  private baseline?: Sample;
  private count = 0;
  private last = -Infinity;
  private bends = new Map<number,{ at: number; value: number }>();

  reset() {
    this.baseline = undefined;
    this.count = 0;
    this.last = -Infinity;
    this.bends.clear();
  }

  solve(p: Landmark[], aspect: number, now: number, rest: Anchors, settings: FollowSettings) {
    if (!visible(p[11]) || !visible(p[12]) || !(aspect > 0 && Number.isFinite(aspect))) return;
    const point = (i: number): Point => [p[i][0]*aspect,p[i][1]];
    const left = point(11), right = point(12), line = sub(left,right);
    const center: Point = [(left[0]+right[0])/2,(left[1]+right[1])/2];
    const span = length(line), roll = angle(line);
    if (span < .075 || Math.abs(roll) > .88) return;
    if (now-this.last > 1600) this.reset();
    const step = clamp((now-this.last)*.011,.1,.95);
    this.last = now;

    this.baseline ??= { center: [...center], span, roll };
    const zero = this.baseline;
    if (this.count < 6) {
      const t = 1 / ++this.count;
      zero.center = [mix(zero.center[0],center[0],t),mix(zero.center[1],center[1],t)];
      zero.span = mix(zero.span,span,t);
      zero.roll = mix(zero.roll,roll,t);
    }
    const width = length(sub(rest.leftShoulder,rest.rightShoulder));
    const dx = clamp(deadband((center[0]-zero.center[0])/zero.span,.014)*width*settings.lateral,-100,100);
    const dy = clamp(deadband((center[1]-zero.center[1])/zero.span,.012)*width*settings.lift,-48,54);
    const tilt = clamp(deadband(roll-zero.roll,.018)*settings.roll,-.3,.3);
    const lean = clamp(dx*.0018+tilt*.42,-.2,.2);
    const pose = neutralPose(rest), j = pose.joints;
    // Distribute the motion between a root translation and two spine segments.
    // Preserve the tracked shoulder midpoint even when the head tilts independently.
    const offset: Point = [dx,dy];
    const shoulderMid: Point = [(rest.leftShoulder[0]+rest.rightShoulder[0])/2,
      (rest.leftShoulder[1]+rest.rightShoulder[1])/2];
    j.chest = add(add(shoulderMid,offset),rotate(sub(rest.chest,shoulderMid),tilt));
    j.root = add(j.chest,rotate(sub(rest.root,rest.chest),lean));
    j.neck = add(j.chest,rotate(sub(rest.neck,rest.chest),tilt));
    j.head = add(j.neck,rotate(sub(rest.head,rest.neck),tilt));
    pose.headTilt = tilt;
    let elbows = 0, wrists = 0;
    for (const side of ["left","right"] as const) {
      const shoulder = `${side}Shoulder` as const, elbow = `${side}Elbow` as const, wrist = `${side}Wrist` as const;
      const index = side === "left" ? 11 : 12;
      j[shoulder] = add(j.chest,rotate(sub(rest[shoulder],rest.chest),tilt));
      const upper = sub(rest[elbow],rest[shoulder]), lower = sub(rest[wrist],rest[elbow]);
      const canBend = visible(p[index+2]) && length(sub(point(index+2),point(index))) > span*.09;
      const canReach = canBend && visible(p[index+4]) && length(sub(point(index+4),point(index+2))) > span*.09;
      if (canBend) elbows++;
      if (canReach) wrists++;
      // A wrist crossing the frame edge often disappears for a frame or two.
      // Hold its relative bend briefly, then release it independently of the shoulder.
      const delta = (bone: Point, i: number, parent: number, limit: number, seen: boolean) => {
        const before = this.bends.get(i);
        let value = 0;
        if (seen) {
          const sensed = angle(sub(point(i+2),point(i)));
          value = clamp(angleDelta(sensed,angle(bone)+parent)*settings.arms,-limit,limit);
        } else if (before && now-before.at < 160) value = before.value;
        if (before) value = clamp(value,before.value-step,before.value+step);
        if (!settings.arms) value = 0;
        this.bends.set(i,{ at: seen ? now : before?.at ?? -Infinity, value });
        return parent+value;
      };
      const arm = delta(upper,index,tilt,1.55,canBend);
      const forearm = delta(lower,index+2,arm,1.85,canReach);
      j[elbow] = add(j[shoulder],rotate(upper,arm));
      j[wrist] = add(j[elbow],rotate(lower,forearm));
      for (const name of ["Hip","Knee","Ankle"] as const) {
        const joint = `${side}${name}` as const;
        j[joint] = add(j.root,sub(rest[joint],rest.root));
      }
    }
    return { pose, elbows, wrists, calibrating: this.count < 6 };
  }
}
