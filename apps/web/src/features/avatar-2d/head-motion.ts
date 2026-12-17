import { Euler, Matrix4, Quaternion } from "three";

export const AXES = ["yaw", "pitch", "roll"] as const;
export type Axis = typeof AXES[number];
export type Angles = Record<Axis, number>;
export const LIMIT = { yaw: 30, pitch: 20, roll: 25 };
export const front = (): Angles => ({ yaw: 0, pitch: 0, roll: 0 });
export type Response = { gain: number; deadzone: number; limit: number; smoothing: number; invert: boolean };
export const responses = (): Record<Axis, Response> => ({
  yaw: { gain: 1, deadzone: 1, limit: 30, smoothing: 80, invert: false },
  pitch: { gain: 1, deadzone: 1, limit: 20, smoothing: 85, invert: false },
  roll: { gain: 1, deadzone: .6, limit: 22, smoothing: 75, invert: false },
});
export const clampAngle = (n: number, limit: number) => Math.max(-limit, Math.min(limit, n));

// MediaPipe -> Three column-major rotation. Translation and scale must not affect angles.
export function readRotation(matrix?: number[]) {
  if (matrix?.length !== 16 || !matrix.every(Number.isFinite)) return null;
  const m = new Matrix4().fromArray(matrix);
  if (m.determinant() < 1e-6) return null;
  return new Quaternion().setFromRotationMatrix(new Matrix4().extractRotation(m)).normalize();
}

export class HeadTracker {
  private baseline = new Quaternion();
  private rotation: Quaternion | null = null;
  private samples: Quaternion[] = [];
  private last = -Infinity;
  private angles = front();
  manual: Angles | null = null;
  raw = front();

  reset() {
    this.manual = null;
    this.samples = [];
    this.baseline.identity();
    this.rotation = null;
    this.last = -Infinity;
    this.angles = front();
    this.raw = front();
  }

  // Share the expression rig's exact neutral frame window and timeout.
  receive(matrix: number[] | undefined, now: number, neutralIndex = 0) {
    this.rotation = readRotation(matrix);
    this.last = now;
    if (neutralIndex === 1) this.samples = [];
    if (neutralIndex && this.rotation) this.samples.push(this.rotation);
    if (neutralIndex === 24 && this.samples.length >= 16) {
      const mean = new Quaternion(0, 0, 0, 0);
      for (const q of this.samples) {
        const sign = q.dot(this.samples[0]) < 0 ? -1 : 1;
        mean.set(mean.x + sign*q.x, mean.y + sign*q.y, mean.z + sign*q.z, mean.w + sign*q.w);
      }
      this.baseline.copy(mean.normalize());
      this.samples = [];
    }
  }

  tick(now: number, dt: number, settings: Record<Axis, Response>) {
    const a = this.rotation && now - this.last < 500
      ? new Euler().setFromQuaternion(this.baseline.clone().invert().multiply(this.rotation), "YXZ")
      : null;
    const deg = 180 / Math.PI;
    // Positive angles point right, down, clockwise in the unmirrored art viewport.
    this.raw = a ? { yaw: a.y * deg, pitch: a.x * deg, roll: -a.z * deg } : front();
    const next = front();
    for (const key of AXES) {
      const r = settings[key], v = this.raw[key];
      const input = Math.sign(v) * Math.max(0, Math.abs(v) - r.deadzone) * r.gain * (r.invert ? -1 : 1);
      const target = this.manual ? this.manual[key] : clampAngle(input, r.limit);
      const t = 1 - Math.exp(-Math.max(0, Math.min(.1, dt)) * 1000 / r.smoothing);
      const value = this.angles[key] + (target - this.angles[key]) * t;
      next[key] = Math.abs(value-target) < .02 ? (target || 0) : value;
    }
    return this.angles = next;
  }
}

export const PART_LABELS = {
  hairL: "왼쪽 옆머리", hairR: "오른쪽 옆머리", fringe: "앞머리",
  earL: "왼쪽 귀", earR: "오른쪽 귀", ornament: "귀걸이 · 장식",
};
export type MovingPart = keyof typeof PART_LABELS;
export const MOVING = Object.keys(PART_LABELS) as MovingPart[];
export type Spring = { strength: number; frequency: number; damping: number };
export function springs(ears = true): Record<MovingPart, Spring> {
  const hair = { strength: 1, frequency: 3.6, damping: .63 };
  const ear = { strength: ears ? .65 : 0, frequency: 5.5, damping: .55 };
  return { hairL: { ...hair }, hairR: { ...hair }, earL: { ...ear }, earR: { ...ear },
    fringe: { strength: .45, frequency: 4.5, damping: .78 },
    ornament: { strength: 1, frequency: 3.2, damping: .36 } };
}

// A damped spring per attachment. Substeps keep motion stable even after frame drops.
export class AttachmentMotion {
  private previous = front();
  private state = new Map<MovingPart, { x: number; y: number; vx: number; vy: number }>();

  step(a: Angles, dt: number, settings: Record<MovingPart, Spring>) {
    const elapsed = Math.min(.1, Math.max(0, dt));
    const steps = Math.max(1, Math.ceil(elapsed * 120)), h = elapsed / steps;
    const dyaw = a.yaw - this.previous.yaw, dpitch = a.pitch - this.previous.pitch;
    const droll = a.roll - this.previous.roll;
    this.previous = a;
    for (const part of MOVING) {
      const p = this.state.get(part) ?? { x: 0, y: 0, vx: 0, vy: 0 };
      const { strength, frequency, damping } = settings[part];
      const side = part.endsWith("L") ? -1 : 1;
      const omega = frequency * 2 * Math.PI;
      const lever = part.startsWith("hair") ? -.9 : part === "fringe" ? .4 : 1.3;
      p.x -= (dyaw * .42 + droll * lever) * strength;
      p.y -= (dpitch * .4 + side * droll * .36) * strength;
      for (let i = 0; i < steps; i++) {
        p.vx -= (omega*omega*p.x + 2*damping*omega*p.vx)*h;
        p.vy -= (omega*omega*p.y + 2*damping*omega*p.vy)*h;
        p.x = clampAngle(p.x + p.vx*h, 12);
        p.y = clampAngle(p.y + p.vy*h, 9);
      }
      if (!strength || Math.abs(p.x)+Math.abs(p.y)+Math.abs(p.vx)+Math.abs(p.vy)<.01)
        p.x = p.y = p.vx = p.vy = 0;
      this.state.set(part, p);
    }
    return this.state;
  }
}
