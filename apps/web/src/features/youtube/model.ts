export type Channel = { id: string; title: string };
export type ConnectedChannel = Channel & { handle: string; avatar: string };
export type Account = {
  configured: boolean; can_edit: boolean; channel: ConnectedChannel | null;
  channels: ConnectedChannel[]; redirect_uri: string; web_origin: string;
};

export function channelLabel(channel: ConnectedChannel) {
  return `${channel.title} (${channel.handle || channel.id})`;
}
export type Video = { id: string; title: string; channel: string; published: string };
export type Results = { items: Video[]; next: string };
export const privacyLabels = { private: "비공개", unlisted: "일부 공개", public: "공개" };
export type Privacy = keyof typeof privacyLabels;
export type VideoInfo = { title: string; description: string; privacy: Privacy };
export type ChannelVideo = VideoInfo & {
  id: string; revision: string; scheduled: string; published: string; thumbnail: string;
  views: string | null; likes: string | null; comments: string | null;
};
export type ChannelPage = Channel & {
  handle: string; avatar: string; subscribers: string | null; views: string | null; public_videos: string | null;
  items: ChannelVideo[]; next: string; previous: string;
};
export type Upload = VideoInfo & {
  artifact_id: string; channel_id: string;
  made_for_kids: boolean; synthetic: boolean; rights_confirmed: boolean;
};

export const videoId = /^[A-Za-z0-9_-]{11}$/;
export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export function linkId(value: string) {
  try {
    const url = new URL(value.trim());
    if (!["http:", "https:"].includes(url.protocol)) return;
    const [, path, second] = url.pathname.split("/");
    const host = url.hostname.replace(/^(www|m|music)\./, "");
    const id = host === "youtu.be" ? path : host !== "youtube.com" ? null
      : path === "watch" ? url.searchParams.get("v")
      : ["shorts", "live", "embed"].includes(path) ? second : null;
    if (id && videoId.test(id)) return id;
  } catch { return; }
}

export function parseBookmarks(raw: string | null): string[] {
  try {
    const ids: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === "string" && videoId.test(id)))] : [];
  } catch { return []; }
}

export function uploadError(input: Pick<VideoInfo, "title" | "description">) {
  if (!input.title.trim() || Array.from(input.title.trim()).length > 100) return "제목은 1~100자로 작성해 주세요.";
  if (/[<>]/.test(input.title + input.description)) return "제목과 설명에서 < 기호와 > 기호를 빼 주세요.";
  if (new TextEncoder().encode(input.description).length > 5000) return "설명은 5,000바이트 이내로 작성해 주세요.";
}

export function message(cause: unknown) {
  return cause instanceof Error ? cause.message : "요청에 실패했습니다. 잠시 후 다시 시도해 주세요.";
}
