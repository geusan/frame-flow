import type { VideoLink } from "./story";

export type Message = {
  project_id?: string;
  revision: number;
  model_alias?: string;
  request_id: string;
  text: string;
  links: VideoLink[];
  materials: string[];
  limit: number;
};
type ChatPort = {
  upload(file: File): Promise<{ id: string }>;
  chat(message: Message): Promise<{ project_id: string; job_id: string }>;
};
type Draft = Omit<Message, "request_id"> & { files: File[] };

export function videoLinks(input: string, overrides: Readonly<Record<string, VideoLink["role"]>> = {}) {
  const result: VideoLink[] = [];
  const seen = new Set<string>();
  for (const match of input.matchAll(/https?:\/\/[^\s<>"'`“”‘’]+/gi)) {
    const url = match[0].replace(/[\])}.,!?。，。…]+$/u, "").replace(/(처럼|같이|으로|에서|을|를|로)$/u, "");
    const key = URL.canParse(url) ? new URL(url).href : url;
    if (seen.has(key)) continue;
    seen.add(key);
    // Only explicit labels opt an inline link into production.
    const label = input.slice(0, match.index).split("\n").pop() ?? "";
    const material = /(?:^|\s)(?:제작\s*소재|소재|원본|footage|source)\s*[:：]\s*$/i.test(label);
    result.push({ url, role: overrides[url] ?? (material ? "material" : "reference") });
  }
  return result;
}

export function messageIssue(links: VideoLink[], attached: number) {
  const refs = links.filter((link) => link.role === "reference").length;
  if (refs > 4 || links.length - refs + attached > 6)
    return "참고 영상 4개와 제작 소재 6개까지 보낼 수 있어요.";
  for (const { url } of links) {
    try {
      const parsed = new URL(url);
      if (parsed.username || parsed.password || url.length > 2083)
        return "로그인 정보가 없는 짧은 공개 링크를 사용해 주세요.";
    } catch {
      return "영상 주소를 확인해 주세요.";
    }
  }
  return "";
}

// Keep uploaded ids and request identity across an interrupted send, scoped to this composer.
export function createSender(api: ChatPort, uuid: () => string) {
  const uploaded = new WeakMap<File, string>();
  let last: { key: string; request: string } | undefined;
  return async ({ files, ...draft }: Draft) => {
    const issue = messageIssue(draft.links, draft.materials.length + files.length);
    if (issue) throw new Error(issue);
    const ids = [...draft.materials];
    for (const file of files) {
      const id = uploaded.get(file) ?? (await api.upload(file)).id;
      uploaded.set(file, id);
      ids.push(id);
    }
    const data = { ...draft, materials: ids };
    const key = JSON.stringify(data);
    if (last?.key !== key) last = { key, request: uuid() };
    const result = await api.chat({ ...data, request_id: last.request });
    last = undefined;
    return result;
  };
}
