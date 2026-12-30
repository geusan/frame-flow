import { z } from "zod";

export const roleNames = {
  hook: "후킹",
  context: "배경",
  escalation: "전개",
  reveal: "반전",
  key_line: "핵심 발언",
  ending: "마무리",
  all: "공통",
};
const scene = z.object({
  source: z.number().int(),
  start_ms: z.number().int(),
  end_ms: z.number().int(),
  role: z.enum(["hook", "context", "escalation", "reveal", "key_line", "ending"]),
  caption: z.string(),
  reason: z.string(),
  rules: z.array(z.string()),
  look: z.object({ zoom: z.number(), outline: z.number(), font_size: z.number(), color: z.string() }),
});
const episode = z.object({
  run_id: z.string(),
  version: z.number(),
  status: z.string(),
  progress: z.number(),
  artifact_id: z.string().nullable(),
  error: z.string().nullable(),
  materials: z.array(z.string()),
  plan: z.object({ title: z.string(), angle: z.string(), scenes: z.array(scene).min(1) }),
});
export const videoLink = z.object({ url: z.string(), role: z.enum(["reference", "material"]) });
export type VideoLink = z.infer<typeof videoLink>;
export const projectHeader = z.object({
  last_activity: z.string().optional(),
  id: z.string(),
  name: z.string(),
  revision: z.number(),
  model_alias: z.string(),
  prompt: z.string(),
  active_job_id: z.string().nullable(),
  workflow_id: z.string().nullable(),
});
const job = z.object({
  id: z.string(),
  kind: z.enum(["learn", "produce", "revise", "replan", "chat"]),
  state: z.enum(["ready", "failed", "planning"]),
  stale: z.boolean(),
  summary: z.string(),
  created_at: z.string(),
  episodes: z.array(episode),
  order: z.object({
    text: z.string().optional(),
    limit: z.number().int().optional(),
    materials: z.array(z.string()).optional(),
    links: z.array(videoLink).optional(),
    feedback: z.string().optional(),
    run_id: z.string().optional(),
    brief: z.string().optional(),
  }),
  cost: z.object({ amount_usd: z.string().nullable(), call_count: z.number() }),
  snapshot: z.object({
    revision: z.number(),
    model: z.string(),
    format_prompt: z.string(),
    result_prompt: z.string().optional(),
    chat_inputs: z.object({ materials: z.array(z.string()), references: z.array(z.string()) }).optional(),
  }),
});
export const project = projectHeader.extend({
  format_prompt: z.string(),
  references: z.array(z.string()),
  jobs: z.array(job),
  rules: z.array(
    z.object({
      id: z.string(),
      role: z.enum(["all", "hook", "context", "escalation", "reveal", "key_line", "ending"]),
      state: z.enum(["confirmed", "ignored", "candidate"]),
      active: z.boolean(),
      source_run: z.string(),
      revised_run: z.string(),
      condition: z.string(),
      feedback: z.string(),
      rule: z.string(),
      start_ms: z.number(),
      end_ms: z.number(),
      replaces: z.array(z.string()),
      font_id: z.string().nullable(),
      reference: z.string().nullable(),
    }),
  ),
});
export type Header = z.infer<typeof projectHeader>;
export type Project = z.infer<typeof project>;
export type Episode = z.infer<typeof episode>;
export type Job = z.infer<typeof job>;
export type RuleState = Project["rules"][number]["state"];
export type Settings = Pick<Header, "name" | "prompt" | "model_alias">;
type Feedback = {
  run_id: string;
  start_ms: number;
  end_ms: number;
  feedback: string;
  remember: boolean;
};
export type Order =
  | { kind: "produce"; materials: string[]; limit: number; brief: string }
  | { kind: "learn"; references: string[] }
  | (Feedback & { kind: "replan" })
  | (Feedback & { kind: "revise"; font_id: string | null; reference: string | null });

export function timeline(item: Episode) {
  let offset = 0;
  return item.plan.scenes.map((scene) => {
    const start = offset;
    offset += scene.end_ms - scene.start_ms;
    return { ...scene, start, end: offset, sourceId: item.materials[scene.source] };
  });
}
export const running = (item: Episode) => !["SUCCEEDED", "CANCELED", "FAILED", "STALE"].includes(item.status);
export const needsRefresh = (value: Project) =>
  Boolean(value.active_job_id) || value.jobs.some((j) => j.episodes.some(running));
export function time(ms: number) {
  return (
    [Math.floor(ms / 60000), Math.floor(ms / 1000) % 60].map((n) => String(n).padStart(2, "0")).join(":") +
    (ms % 1000
      ? "." +
        String(ms % 1000)
          .padStart(3, "0")
          .replace(/0+$/, "")
      : "")
  );
}
export function rangeIssue(item: Episode, start: number, end: number, replan = false) {
  const shots = timeline(item);
  if (!(start >= 0 && end > start && end <= shots[shots.length - 1].end))
    return "영상 안에서 시작과 끝을 선택하세요.";
  if (replan) return "";
  const points = [...new Set([0, ...shots.map((s) => s.end), start, end])].sort((a, b) => a - b);
  if (points.length > 12) return "최대 11개 장면까지 가능합니다. 장면 전체를 선택하세요.";
  if (points.some((p, i) => i > 0 && p - points[i - 1] < 100))
    return "장면 경계에서 0.1초 이상 떨어지도록 조정하세요.";
  return "";
}
