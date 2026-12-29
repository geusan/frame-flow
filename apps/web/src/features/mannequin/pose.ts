import { Euler, MathUtils, Mesh, Quaternion, Vector3 } from "three";
import type { Mannequin } from "./model";

// All sides are the character's own. Angles are in degrees in the local
// coordinate frame of the parent joint, never relative to the camera.
const torso = { lean: ["상체 숙이기", -25, 60], turn: ["몸통 돌리기", -60, 60], tilt: ["옆으로 기울이기", -35, 35],
  nod: ["고개 숙이기", -40, 55], look: ["고개 돌리기", -80, 80], roll: ["고개 기울이기", -35, 35] } as const;
const arm = { lift: ["팔 앞으로", -45, 175], spread: ["팔 벌리기", -16, 155], twist: ["위팔 회전", -90, 100],
  elbow: ["팔꿈치 굽히기", 0, 145], wrist: ["손목 굽히기", -65, 65], hand: ["손목 돌리기", -95, 95] } as const;
const leg = { thigh: ["다리 앞으로", -35, 120], apart: ["다리 벌리기", -16, 60], knee: ["무릎 굽히기", 0, 145],
  ankle: ["발목 굽히기", -30, 42] } as const;
export const groups = { torso, leftArm: arm, rightArm: arm, leftLeg: leg, rightLeg: leg };
export type Part = keyof typeof groups;
export const partTitles: Record<Part, string> = { torso: "상체·머리", leftArm: "왼팔", rightArm: "오른팔", leftLeg: "왼다리", rightLeg: "오른다리" };
export type Pose = { [P in Part]?: Partial<Record<keyof typeof groups[P], number>> };
const chair = { thigh: 90, knee: 90 };
const reading = { lift: 14, spread: 1, twist: -27, elbow: 103, wrist: -12, hand: 12 };
export const presets: Record<string, Pose> = {
  "기본": {},
  "독서": { torso: { lean: 10, nod: 31 }, leftArm: reading, rightArm: reading, leftLeg: chair, rightLeg: chair },
  "앉기": { leftLeg: chair, rightLeg: chair, leftArm: { lift: 12, twist: -27, elbow: 55 },
    rightArm: { lift: 12, twist: -27, elbow: 55 } },
  "걷기": { torso: { lean: 4, turn: -7 }, leftArm: { lift: -17, elbow: 11 }, rightArm: { lift: 25, elbow: 17 },
    leftLeg: { thigh: 24, knee: 7, ankle: 14 }, rightLeg: { thigh: -14, knee: 22, ankle: 8 } },
  "손 인사": { torso: { roll: -7 }, rightArm: { spread: 66, twist: 87, elbow: 107, hand: -5 }, leftArm: { lift: 6, elbow: 8 } },
  "셀카": {
    torso: { lean: 10.3, turn: 9.6, tilt: 3, nod: -17, look: -29, roll: 3 },
    rightArm: { lift: 122.8, spread: 20, twist: -7.7, elbow: 3, wrist: 31, hand: 13 },
    leftArm: { lift: -13, spread: -8, twist: -21, elbow: 8 },
    leftLeg: { thigh: 5.8, apart: -6.8, ankle: 5.8 },
    rightLeg: { thigh: -5.6, apart: -3.5, ankle: -5.6 },
  },
};

export function normalizePose(value: unknown): Pose {
  const result: Pose = {};
  if (!value || typeof value !== "object") return result;
  for (const part of Object.keys(groups) as Part[]) {
    const raw = (value as Record<string, unknown>)[part];
    if (!raw || typeof raw !== "object") continue;
    const values: Record<string, number> = {};
    for (const [key, [, min, max]] of Object.entries(groups[part])) {
      const n = (raw as Record<string, unknown>)[key];
      if (typeof n === "number" && Number.isFinite(n) && n !== 0) values[key] = MathUtils.clamp(n, min, max);
    }
    if (Object.keys(values).length) result[part] = values;
  }
  return result;
}

const rad = MathUtils.degToRad;
function rotation(x = 0, y = 0, z = 0) {
  return new Quaternion().setFromEuler(new Euler(rad(x), rad(y), rad(z), "ZXY"));
}

function hinge(center: Vector3, q: Quaternion) {
  const blend = new Quaternion();
  return (p: Vector3, weight = 1) => {
    if (weight <= 0 || q.w === 1) return;
    p.sub(center).applyQuaternion(weight >= 1 ? q : blend.identity().slerp(q, weight)).add(center);
  };
}

// Joint markers and mesh deformation must share the same transforms.
function chainFor({ shoulder, elbow, hip, scale }: Mannequin["joints"], pose: Pose) {
  const pivot = (x: number, y: number, z = 0) => new Vector3(x, y, z).multiplyScalar(scale);
  const t = pose.torso ?? {};
  const spine = hinge(pivot(0, 94), rotation(t.lean, t.turn, t.tilt));
  const head = hinge(pivot(0, 148, .5), rotation(t.nod, t.look, t.roll));
  function limbs(side: number) {
    const a = (side > 0 ? pose.leftArm : pose.rightArm) ?? {};
    const l = (side > 0 ? pose.leftLeg : pose.rightLeg) ?? {};
    const upper = hinge(pivot(side * (shoulder - 1.5), 132, -.8),
      rotation(-(a.lift ?? 0), side * (a.twist ?? 0), side * (a.spread ?? 0)));
    const forearm = hinge(pivot(side * elbow, 104.5, -3.1), rotation(-(a.elbow ?? 0)));
    const wrist = hinge(pivot(side * (elbow + 6.8), 76.3, 2.6), rotation(-(a.wrist ?? 0), side * (a.hand ?? 0)));
    const thigh = hinge(pivot(side * hip, 85, -1), rotation(-(l.thigh ?? 0), 0, side * (l.apart ?? 0)));
    const knee = hinge(pivot(side * (hip + 1.78), 47, 1.17), rotation(l.knee));
    const foot = hinge(pivot(side * (hip + 3.85), 8, -1.08), rotation(l.ankle));
    return { upper, forearm, wrist, thigh, knee, foot };
  }
  const left = limbs(1), right = limbs(-1);
  const pelvis = hinge(pivot(0, 85, -1), rotation(
    -((pose.leftLeg?.thigh ?? 0) + (pose.rightLeg?.thigh ?? 0)) / 2,
    0, ((pose.leftLeg?.apart ?? 0) - (pose.rightLeg?.apart ?? 0)) / 2,
  ));
  return { spine, head, left, right, pivot, pelvis };
}

export const handles = [
  ["head", "torso", "고개", ["nod", "look", "roll"]],
  ["leftElbow", "leftArm", "왼쪽 팔꿈치", ["lift", "spread"]],
  ["rightElbow", "rightArm", "오른쪽 팔꿈치", ["lift", "spread"]],
  ["leftWrist", "leftArm", "왼쪽 손목", ["lift", "spread", "twist", "elbow"]],
  ["rightWrist", "rightArm", "오른쪽 손목", ["lift", "spread", "twist", "elbow"]],
  ["leftKnee", "leftLeg", "왼쪽 무릎", ["thigh", "apart"]],
  ["rightKnee", "rightLeg", "오른쪽 무릎", ["thigh", "apart"]],
  ["leftAnkle", "leftLeg", "왼쪽 발목", ["thigh", "apart", "knee"]],
  ["rightAnkle", "rightLeg", "오른쪽 발목", ["thigh", "apart", "knee"]],
] as const;
export type Handle = typeof handles[number];

export function jointPosition(joints: Mannequin["joints"], pose: Pose, [name]: Handle) {
  const { pivot, head, spine, left, right } = chainFor(joints, pose);
  if (name === "head") {
    const p = pivot(0, 158, 10);
    head(p);
    spine(p);
    return p;
  }
  const side = name.startsWith("left") ? 1 : -1;
  const limb = side > 0 ? left : right;
  const { elbow, hip } = joints;
  if (name.endsWith("Elbow") || name.endsWith("Wrist")) {
    const p = name.endsWith("Elbow") ? pivot(side * elbow, 104.5, -3.1) : pivot(side * (elbow + 6.8), 76.3, 2.6);
    limb.forearm(p);
    limb.upper(p);
    spine(p);
    return p;
  }
  const p = name.endsWith("Knee") ? pivot(side * (hip + 1.78), 47, 1.17) : pivot(side * (hip + 3.85), 8, -1.08);
  limb.knee(p);
  limb.thigh(p);
  return p;
}

// Damped least squares in screen space. Update only the chain above the
// dragged joint and clamp each step at the same limits as the sliders.
type Point = { x: number; y: number };
export function dragJoint(joints: Mannequin["joints"], start: Pose, handle: Handle, target: Point, project: (p: Vector3) => Point): Pose {
  const [, part, , keys] = handle;
  const angles: Record<string, number> = { ...start[part] };
  const next = { ...start, [part]: angles };
  const limits: Record<string, readonly [string, number, number]> = groups[part];
  const sample = () => project(jointPosition(joints, next, handle));
  for (let step = 0; step < 12; step++) {
    const at = sample();
    const dx = target.x - at.x, dy = target.y - at.y;
    if (dx * dx + dy * dy < .5) break;
    let xx = .25, xy = 0, yy = .25;
    const columns = keys.map(key => {
      const value = angles[key] ?? 0;
      angles[key] = value + .5;
      const b = sample();
      angles[key] = value;
      const x = (b.x - at.x) * 2, y = (b.y - at.y) * 2;
      xx += x*x; xy += x*y; yy += y*y;
      return { key, x, y };
    });
    const determinant = xx * yy - xy * xy;
    const u = (dx * yy - dy * xy) / determinant, v = (dy * xx - dx * xy) / determinant;
    for (const { key, x, y } of columns) {
      const [, min, max] = limits[key];
      angles[key] = MathUtils.clamp(angles[key] + MathUtils.clamp(x * u + y * v, -8, 8), min, max);
    }
  }
  return next;
}

// Pose the existing measured geometry. Always evaluate from the same bind
// positions, so scrubbing and switching presets cannot accumulate distortion.
export function poseRig(model: Mannequin) {
  const { scale } = model.joints;
  const pieces = model.body.children.flatMap(mesh => mesh instanceof Mesh
    ? [{ mesh, bind: mesh.geometry.getAttribute("position").clone() }] : []);
  const point = new Vector3(), opposite = new Vector3(), shared = new Vector3();
  return (pose: Pose) => {
    const { left, right, head, spine, pelvis } = chainFor(model.joints, pose);
    for (const { mesh, bind } of pieces) {
      const vertices = mesh.geometry.getAttribute("position");
      const isArm = /^(Arm|Hand|Thumb)\./.test(mesh.name);
      const isHead = mesh.name === "Head" || mesh.name.startsWith("Ear.");
      for (let i = 0; i < bind.count; i++) {
        point.fromBufferAttribute(bind, i);
        const y = point.y / scale;
        const limb = point.x > 0 ? left : right;
        if (isArm) {
          limb.wrist(point, 1 - MathUtils.smoothstep(y, 72, 81));
          limb.forearm(point, 1 - MathUtils.smoothstep(y, 98, 111));
          limb.upper(point);
          spine(point);
        } else if (isHead) {
          head(point);
          spine(point);
        } else {
          limb.foot(point, 1 - MathUtils.smoothstep(y, 4, 12));
          limb.knee(point, 1 - MathUtils.smoothstep(y, 39, 55));
          const flex = 1 - MathUtils.smoothstep(y, 74, 96);
          // Ease independent leg rotations into a common rigid transform at
          // the hip measurement plane. This preserves the ring during a stride.
          const join = flex ? MathUtils.smoothstep(y, 76, 88.99) : 0;
          if (join) pelvis(shared.copy(point), flex);
          const across = (1 - MathUtils.smoothstep(Math.abs(point.x) / scale, 0, 6))
            * MathUtils.smoothstep(y, 70, 80) * .5;
          if (across && flex) {
            (limb === left ? right : left).thigh(opposite.copy(point), flex);
            limb.thigh(point, flex);
            point.lerp(opposite, across);
          } else limb.thigh(point, flex);
          if (join) point.lerp(shared, join);
          head(point, MathUtils.smoothstep(y, 140, 149));
          spine(point, MathUtils.smoothstep(y, 88, 106));
        }
        vertices.setXYZ(i, point.x, point.y, point.z);
      }
      vertices.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      mesh.geometry.computeBoundingBox();
      mesh.geometry.computeBoundingSphere();
    }
  };
}
