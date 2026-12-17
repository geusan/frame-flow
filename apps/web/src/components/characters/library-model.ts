import type { CanvasDocument, CharacterRecord, CharacterLibrarySettings } from "../../lib/api";

export type View = CharacterRecord["images"][number];
export type SaveSettings = (id: string, changes: Partial<CharacterLibrarySettings>) => Promise<boolean>;
export const trainingLabels = {
  UNTRAINED: "미학습", IN_QUEUE: "대기 중", IN_PROGRESS: "학습 중", READY: "학습 완료", FAILED: "실패", CANCELLED: "취소됨",
};
export function lookName(item: CharacterRecord) {
  return item.library?.look_name || item.name.split(" · ").slice(1).join(" · ") || (item.library?.parent_id ? item.name : "기본");
}

export function identityName(item: CharacterRecord) {
  return item.name.split(" · ")[0] || item.name;
}

export function characterLabels(items: CharacterRecord[]) {
  const labels = new Map<string, string>();
  for (const group of characterGroups(items)) {
    const name = identityName(group[0]);
    for (const item of group) {
      labels.set(item.id, group.length > 1 || item.library?.look_name ? `${name} · ${lookName(item)}` : item.name);
    }
  }
  return labels;
}

export function coverView(item: CharacterRecord) {
  return item.images.find(view => view.artifact_id === item.library?.cover_id)
    ?? item.images.find(view => ["front", "face_closeup", "closeup", "headshot"].includes(view.role))
    ?? item.images.find(view => view.url === item.cover_url)
    ?? item.images[0];
}

export function supportingViews(item: CharacterRecord) {
  const cover = coverView(item);
  const ids = item.library?.pinned_ids ?? [];
  const priority = (view: View) => {
    const index = ids.indexOf(view.artifact_id);
    if (index !== -1) return index;
    if (["baseline", "front_full"].includes(view.role)) return 2;
    if (["profile", "profile_left", "daily_life"].includes(view.role)) return 3;
    return 4;
  };
  return item.images.filter(view => view !== cover).sort((a, b) => priority(a) - priority(b)).slice(0, 2);
}

export function characterGroups(items: CharacterRecord[]) {
  const byId = new Map(items.map(item => [item.id, item]));
  const groups = new Map<string, CharacterRecord[]>();
  for (const item of items) {
    const parent = byId.get(item.library?.parent_id ?? "") ?? item;
    if (!groups.has(parent.id)) groups.set(parent.id, [parent]);
    if (item !== parent) groups.get(parent.id)!.push(item);
  }
  return Array.from(groups.values());
}

export function usesCharacter(canvas: CanvasDocument, character: CharacterRecord) {
  const ids = new Set([character.id, ...character.images.map(view => view.artifact_id)]);
  return canvas.nodes.some(node => {
    const data = node.data as { config?: { character_id?: string; artifact_id?: string }; configText?: string; outputArtifactIds?: string[] } | undefined;
    return [data?.config?.character_id, data?.config?.artifact_id, data?.configText, ...data?.outputArtifactIds ?? []]
      .some(id => id && ids.has(id));
  });
}

const labels: Record<string, string> = {
  baseline: "기준 전신", front_full: "정면 전신", front: "정면", closeup: "얼굴", face_closeup: "얼굴",
  profile: "측면", profile_left: "왼쪽 측면", profile_right: "오른쪽 측면", back: "뒷모습",
  three_quarter_left: "왼쪽 사선", three_quarter_right: "오른쪽 사선", three_quarter_full: "사선 전신",
  back_three_quarter: "뒤쪽 사선", smile: "미소", daily_life: "일상", work_scene: "작업",
  reference: "참조 사진", action: "동작", seated: "앉은 자세", rim_light: "역광",
};
export function viewLabel(view: View) {
  return labels[view.role] ?? view.role.replaceAll("_", " ");
}
