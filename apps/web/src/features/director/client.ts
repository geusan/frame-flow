import type { Message } from "./chat";
import { z } from "zod";
import { API_BASE, frameflowApi, request } from "@/lib/api";
import { project, projectHeader, type Header, type Order, type Settings, type RuleState } from "./story";

const endpoint = (id: string) => "/projects/" + encodeURIComponent(id);
const json = (data: unknown, method = "POST") => ({ method, body: JSON.stringify(data) });

export const director = {
  list: async (signal: AbortSignal) => projectHeader.array().parse(await request("/projects", { signal })),
  chat: async (data: Message) =>
    z
      .object({ project_id: z.string(), job_id: z.string() })
      .parse(await request("/projects/chat", json(data))),
  detail: async (id: string, signal: AbortSignal) => project.parse(await request(endpoint(id), { signal })),
  save: async (p: Header, data: Settings) =>
    projectHeader.parse(await request(endpoint(p.id), json({ ...data, revision: p.revision }, "PATCH"))),
  rule: async (p: Header, id: string, state: RuleState) =>
    projectHeader.parse(
      await request(
        endpoint(p.id) + "/rules/" + encodeURIComponent(id),
        json({ state, revision: p.revision }, "PATCH"),
      ),
    ),
  release: (p: Header, id: string) =>
    request(endpoint(p.id) + "/jobs/" + encodeURIComponent(id) + "/release", json({})),
  order: async (p: Header, order: Order, requestId: string) => {
    const { kind, ...data } = order;
    return z
      .object({ job_id: z.string() })
      .parse(
        await request(
          endpoint(p.id) + "/" + kind,
          json({ ...data, revision: p.revision, request_id: requestId }),
        ),
      );
  },
  importReference: async (url: string) => {
    const [item] = await frameflowApi.inspectReferences([url.trim()]);
    if (!item) throw new Error("레퍼런스를 확인할 수 없습니다.");
    return item.duplicate_reference_id ?? (await frameflowApi.importReference(item)).reference_id;
  },
  assets: async () => {
    const [clips, refs, fonts] = await Promise.all([
      frameflowApi.listAllArtifacts(["Video"]),
      frameflowApi.listReferences(),
      frameflowApi.listFonts(),
    ]);
    return {
      clips: clips.map((a) => ({ id: a.id, name: a.filename })),
      refs: refs.map((a) => ({ id: a.id, name: a.title })),
      fonts: fonts.map((a) => ({ id: a.artifact_id, name: a.display_name })),
    };
  },
  upload: async (source: File | string) => {
    const item =
      typeof source === "string"
        ? await frameflowApi.importArtifactUrl(source.trim())
        : await frameflowApi.uploadArtifact(source);
    if (item.type !== "Video") throw new Error("영상 파일을 선택하세요.");
    return { id: item.artifact_id, name: item.filename };
  },
  content: (id: string) => API_BASE + "/artifacts/" + encodeURIComponent(id) + "/content",
};
export type Director = typeof director;
