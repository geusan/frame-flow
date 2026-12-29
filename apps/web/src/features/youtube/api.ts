import { API_BASE } from "@/lib/api";
import { privacyLabels, videoId, type Account, type ChannelPage, type ChannelVideo, type ConnectedChannel, type Privacy, type Results, type Upload, type Video, type VideoInfo } from "./model";

export const accountsKey = "frameflow.youtube.accounts-updated";
export function notifyOtherTabs() {
  try { localStorage.setItem(accountsKey, String(Date.now())); }
  catch { /* Server checks still reject requests for a stale channel. */ }
}

const invalid = () => new Error("YouTube 연결 응답을 확인할 수 없습니다.");
const object = (data: unknown): data is Record<string, unknown> => !!data && typeof data === "object";
const privacy = (value: unknown): value is Privacy => typeof value === "string" && Object.hasOwn(privacyLabels, value);

function isConnectedChannel(item: unknown): item is ConnectedChannel {
  return object(item) && typeof item.id === "string" && !!item.id && typeof item.title === "string"
    && typeof item.handle === "string" && typeof item.avatar === "string";
}

export function accountStatus(data: unknown): Account {
  if (!object(data) || typeof data.configured !== "boolean" || typeof data.redirect_uri !== "string"
    || typeof data.web_origin !== "string" || !Array.isArray(data.channels)
    || !data.channels.every(isConnectedChannel)) throw invalid();
  const channels: ConnectedChannel[] = data.channels;
  const selected = data.channel;
  const channel = object(selected) ? channels.find(item => item.id === selected.id) : null;
  if ((selected !== null && !channel) || (!channel && channels.length)
    || new Set(channels.map(item => item.id)).size !== channels.length) throw invalid();
  return { configured: data.configured, can_edit: data.can_edit === true, redirect_uri: data.redirect_uri,
    web_origin: data.web_origin, channels, channel: channel ?? null };
}

function isVideo(item: unknown): item is Video {
  return object(item) && typeof item.id === "string" && videoId.test(item.id) && typeof item.title === "string"
    && typeof item.channel === "string" && typeof item.published === "string";
}

const count = (value: unknown) => value === null || (typeof value === "string" && /^\d+$/.test(value));

function isChannelVideo(item: unknown): item is ChannelVideo {
  return object(item) && typeof item.id === "string" && videoId.test(item.id)
    && typeof item.revision === "string" && /^[a-f0-9]{64}$/.test(item.revision)
    && typeof item.title === "string" && typeof item.description === "string" && privacy(item.privacy)
    && typeof item.scheduled === "string" && typeof item.published === "string" && typeof item.thumbnail === "string"
    && count(item.views) && count(item.likes) && count(item.comments);
}

export function channelPage(data: unknown, id: string): ChannelPage {
  if (!object(data) || data.id !== id || typeof data.title !== "string" || typeof data.handle !== "string" || typeof data.avatar !== "string"
    || typeof data.next !== "string" || typeof data.previous !== "string" || !count(data.subscribers)
    || !count(data.views) || !count(data.public_videos) || !Array.isArray(data.items)
    || !data.items.every(isChannelVideo)) throw invalid();
  return data as ChannelPage;
}

export function results(data: unknown): Results {
  if (!object(data) || !Array.isArray(data.items) || !data.items.every(isVideo) || typeof data.next !== "string") throw invalid();
  return { items: data.items, next: data.next };
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const response = await fetch(`${API_BASE}/youtube/${path}`, { credentials: "include", cache: "no-store", ...init });
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401 && !init?.signal?.aborted) window.dispatchEvent(new Event("youtube:disconnected"));
    throw new Error(object(data) && typeof data.detail === "string" ? data.detail : `YouTube 요청 실패 (${response.status})`);
  }
  return data;
}

export const youtubeApi = {
  async status(signal?: AbortSignal): Promise<Account> {
    return accountStatus(await request("status", { signal }));
  },
  async selectChannel(id: string) {
    const account = accountStatus(await request(`connection/select?${new URLSearchParams({ channel_id: id })}`, { method: "POST" }));
    if (account.channel?.id !== id) throw invalid();
    return account;
  },
  async authorize() {
    const data = await request("connect", { method: "POST" });
    if (!object(data) || typeof data.url !== "string" || new URL(data.url).origin !== "https://accounts.google.com") throw invalid();
    return data.url;
  },
  async disconnect(id: string) {
    const data = await request(`connection?${new URLSearchParams({ channel_id: id })}`, { method: "DELETE" });
    if (!object(data) || typeof data.revoked !== "boolean") throw invalid();
    return data.revoked;
  },
  async channel(id: string, page: string, q: string, signal: AbortSignal) {
    const params = new URLSearchParams({ channel_id: id, page, q });
    return channelPage(await request(`channel?${params}`, { signal }), id);
  },
  async edit(channelId: string, video: ChannelVideo, info: VideoInfo) {
    const data = await request(`videos/${video.id}`, {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ channel_id: channelId, revision: video.revision, ...info }),
    });
    if (!isChannelVideo(data) || data.id !== video.id) throw invalid();
    return data;
  },
  async search(channelId: string, q: string, order: string, mine: boolean, page: string, signal: AbortSignal) {
    return results(await request(`search?${new URLSearchParams({ channel_id: channelId, q, order, mine: String(mine), page })}`, { signal }));
  },
  async videos(channelId: string, ids: string[], signal: AbortSignal) {
    return results(await request(`videos?${new URLSearchParams({ channel_id: channelId, ids: ids.join(",") })}`, { signal }));
  },
  async upload(payload: Upload) {
    const data = await request("uploads", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    if (!object(data) || typeof data.id !== "string" || !videoId.test(data.id)) throw invalid();
    return { id: data.id, privacy: privacy(data.privacy) ? data.privacy : null };
  },
};
