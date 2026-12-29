import { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, ExternalLink, Link2, Search, Sparkles } from "lucide-react";
import { SearchField } from "@/components/shared/search-field";
import { Button } from "@/components/ui/button";
import { NativeSelect } from "@/components/ui/native-select";
import { TabsContent } from "@/components/ui/tabs";
import { youtubeApi } from "./api";
import { linkId, message, watchUrl, type Channel, type Results, type Video } from "./model";
import { VideoLibrary } from "./library";
import styles from "./youtube.module.css";

type Props = {
  mode: string; saved: string[]; channel?: Channel | null;
  toggle: (id: string) => void; onSettings: () => void;
  onGenerate: (video: Video) => void; onSelect: (id: string) => void;
};

const fallback = (id: string): Video => ({ id, title: `YouTube · ${id}`, channel: "", published: "" });

export function Reference({ video }: { video: Video }) {
  return <a className={styles.reference} href={watchUrl(video.id)} target="_blank" rel="noreferrer">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img loading="lazy" src={`https://i.ytimg.com/vi/${video.id}/mqdefault.jpg`} alt="" />
    <span><strong>{video.title}</strong><small>{[video.channel, video.published].filter(Boolean).join(" · ") || "YouTube에서 보기"} <ExternalLink size={12} /></small></span>
  </a>;
}

function VideoGrid({ videos, saved, toggle, onGenerate }: Pick<Props, "saved" | "toggle" | "onGenerate"> & { videos: Video[] }) {
  return <div className={styles.grid}>
    {videos.map(video => {
      const marked = saved.includes(video.id);
      return <article key={video.id} className={styles.card}>
        <Reference video={video} />
        <div className={styles.actions}>
          <Button size="sm" variant={marked ? "secondary" : "ghost"} aria-pressed={marked} onClick={() => toggle(video.id)}>
            {marked ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}{marked ? "저장 해제" : "저장"}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onGenerate(video)}><Sparkles size={14} />참고해 만들기</Button>
        </div>
      </article>;
    })}
  </div>;
}

function Saved(props: Props) {
  const [page, setPage] = useState(0);
  const index = Math.max(0, Math.min(page, Math.ceil(props.saved.length / 24) - 1));
  const ids = props.saved.slice(index * 24, (index + 1) * 24);
  const key = ids.join(",");
  const [metadata, setMetadata] = useState<Video[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!key || !props.channel) return;
    const controller = new AbortController();
    youtubeApi.videos(props.channel.id, key.split(","), controller.signal).then(result => {
      if (!controller.signal.aborted) { setMetadata(result.items); setError(""); }
    }).catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    return () => controller.abort();
  }, [key, props.channel]);
  return <>
    <div className={styles.heading}><h2>보관한 영상</h2><small>이 브라우저에 저장한 YouTube 링크</small></div>
    {error && <p className={styles.error} role="alert">{error}</p>}
    {!ids.length ? <p className={styles.empty}>영상 찾기에서 마음에 드는 영상을 저장하세요.</p>
      : <VideoGrid {...props} videos={ids.map(id => metadata.find(item => item.id === id) ?? fallback(id))} />}
    {props.saved.length > 24 && <div className={styles.row}>
      <Button variant="secondary" disabled={!index} onClick={() => setPage(index - 1)}>이전</Button>
      <Button variant="secondary" disabled={(index + 1) * 24 >= props.saved.length} onClick={() => setPage(index + 1)}>다음</Button>
    </div>}
  </>;
}

export function Discover(props: Props) {
  const { channel, onSettings, onSelect } = props;
  const [query, setQuery] = useState("");
  const [order, setOrder] = useState("relevance");
  const [mine, setMine] = useState(false);
  const [result, setResult] = useState<(Results & { q: string; order: string; owner?: string; mine: boolean })>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const current = result?.owner === channel?.id ? result : undefined;
  const id = linkId(query);
  useEffect(() => () => abort.current?.abort(), []);

  async function search(more: boolean) {
    if (!more && !query.trim()) return;
    const q = more && current ? current.q : query.trim();
    const sort = more && current ? current.order : order;
    const ownChannel = more && current ? current.mine : mine;
    const video = linkId(q);
    setError("");
    if (!channel && !video) { onSettings(); return; }
    abort.current?.abort();
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true);
    try {
      const data = !channel ? { items: video ? [fallback(video)] : [], next: "" }
        : video ? await youtubeApi.videos(channel.id, [video], controller.signal)
        : await youtubeApi.search(channel.id, q, sort, ownChannel, more && current ? current.next : "", controller.signal);
      if (controller.signal.aborted) return;
      const items = [...(more && current ? current.items : []), ...data.items];
      setResult({ q, order: sort, mine: ownChannel, items: [...new Map(items.map(item => [item.id, item])).values()], next: data.next, owner: channel?.id });
    } catch (cause) {
      if (!controller.signal.aborted) setError(message(cause));
    } finally { if (!controller.signal.aborted) setBusy(false); }
  }

  return <>
    <TabsContent value="search" className={styles.pane}>
      <form className={styles.search} onSubmit={event => { event.preventDefault(); void search(false); }}>
        <div className={styles.heading}>
          <h2>YouTube 영상 찾기</h2>
          {channel && <NativeSelect aria-label="검색 범위" disabled={!!id} value={mine ? "mine" : "all"} onChange={e => setMine(e.target.value === "mine")}>
            <option value="all">YouTube 전체</option><option value="mine">내 채널</option>
          </NativeSelect>}
        </div>
        <div className={styles.filters}>
          <SearchField value={query} maxLength={200} placeholder="검색어 또는 YouTube 영상 링크" aria-label="검색어 또는 YouTube 영상 링크"
            inputClassName="text-foreground" onChange={e => setQuery(e.target.value)} />
          <NativeSelect aria-label="정렬" value={order} disabled={!!id} onChange={e => setOrder(e.target.value)}>
            <option value="relevance">관련성순</option><option value="date">최신순</option><option value="viewCount">조회수순</option>
          </NativeSelect>
          <Button className={styles.primary} disabled={busy || !query.trim()}>{id ? <Link2 size={15} /> : <Search size={15} />}{busy ? "찾는 중…" : id ? "링크 열기" : "검색"}</Button>
        </div>
        <p>{channel ? "영상 링크는 이 브라우저의 보관함에 저장됩니다." : "설정에서 계정을 연결하면 키워드로 검색할 수 있습니다. 영상 링크는 연결 전에도 보관할 수 있습니다."}</p>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}
      {current ? <>
        <div className={styles.heading}><h2>검색 결과</h2><Button variant="ghost" size="sm" onClick={() => { setQuery(""); setResult(undefined); setError(""); }}>검색 지우기</Button></div>
        {!current.items.length && <p className={styles.empty}>영상을 찾지 못했습니다. 검색어나 링크를 확인하세요.</p>}
        <VideoGrid {...props} videos={current.items} />
        {current.next && <Button className="mx-auto" variant="secondary" disabled={busy} onClick={() => void search(true)}>더 보기</Button>}
      </> : <VideoLibrary recent onSelect={onSelect} />}
    </TabsContent>
    <TabsContent value="saved" className={styles.pane}><Saved {...props} /></TabsContent>
  </>;
}
