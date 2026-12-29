import { useEffect, useRef, useState } from "react";
import { Bookmark, BookmarkCheck, ChevronLeft, ChevronRight, Clock, CloudUpload, ExternalLink, Eye, Globe2, Link2, LockKeyhole, MessageSquare, Pencil, RefreshCw, ThumbsUp, X } from "lucide-react";
import { SearchField } from "@/components/shared/search-field";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { youtubeApi } from "./api";
import { MetadataFields } from "./metadata-fields";
import { message, privacyLabels, uploadError, watchUrl, type ChannelPage, type ChannelVideo, type VideoInfo } from "./model";
import styles from "./youtube.module.css";

const privacyIcon = { private: LockKeyhole, unlisted: Link2, public: Globe2 };
const number = (value: string | null) => value === null ? "—" : BigInt(value).toLocaleString("ko-KR");

function EditVideo({ channel, video, close, saved }: {
  channel: ChannelPage; video: ChannelVideo; close: () => void; saved: (updated: ChannelVideo) => void;
}) {
  const [info, setInfo] = useState<VideoInfo>({ title: video.title, description: video.description, privacy: video.privacy });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lock = useRef(false);
  const issue = uploadError(info);
  const visibilityChange = info.privacy !== video.privacy;
  const changed = visibilityChange || info.title !== video.title || info.description !== video.description;

  async function submit() {
    if (lock.current || issue || !changed) return;
    lock.current = true;
    setBusy(true);
    setError("");
    try { saved(await youtubeApi.edit(channel.id, video, info)); }
    catch (cause) { setError(message(cause)); }
    finally { lock.current = false; setBusy(false); }
  }

  return <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
    <DialogContent className={`${styles.dialog} ${styles.panel}`} showCloseButton={!busy}>
      <DialogTitle>영상 정보 수정</DialogTitle>
      <DialogDescription>{channel.title} · <a href={watchUrl(video.id)} target="_blank" rel="noreferrer">YouTube에서 보기</a></DialogDescription>
      <fieldset className={styles.fields} disabled={busy}>
        <MetadataFields info={info} onChange={setInfo} scheduled={video.scheduled} />
      </fieldset>
      {visibilityChange && <p role="status" className={styles.warning}>
        {privacyLabels[video.privacy]} → {privacyLabels[info.privacy]} · {info.privacy === "public"
          ? "저장하면 누구나 볼 수 있습니다." : info.privacy === "unlisted" ? "링크가 있는 사람은 볼 수 있습니다." : "초대받은 사용자와 나만 볼 수 있습니다."}
      </p>}
      {(issue || error) && <p className={styles.error} role="alert">{issue || error}</p>}
      <DialogFooter>
        <Button variant="secondary" disabled={busy} onClick={close}>취소</Button>
        <Button className={styles.primary} disabled={busy || !!issue || !changed} onClick={() => void submit()}>
          {busy ? "저장 중…" : visibilityChange ? `${privacyLabels[info.privacy]}로 저장` : "변경사항 저장"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

function VideoRow({ item, edit, marked, toggle }: {
  item: ChannelVideo; edit?: () => void; marked: boolean; toggle: (id: string) => void;
}) {
  const Icon = item.scheduled ? Clock : privacyIcon[item.privacy];
  return <li className={styles.videoRow}>
    <a href={watchUrl(item.id)} target="_blank" rel="noreferrer" className={styles.videoTitle}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={item.thumbnail || `https://i.ytimg.com/vi/${item.id}/mqdefault.jpg`} alt="" loading="lazy" referrerPolicy="no-referrer" />
      <span><strong>{item.title}</strong><small>{item.published}</small></span>
    </a>
    <span className={styles.privacy} data-privacy={item.privacy}>
      <Icon size={14} />{item.scheduled ? "예약됨" : privacyLabels[item.privacy]}
    </span>
    <div className={styles.engagement}>
      <span title="조회수"><Eye size={15} /><span className="sr-only">조회수 </span>{number(item.views)}</span>
      <span title="좋아요"><ThumbsUp size={14} /><span className="sr-only">좋아요 </span>{number(item.likes)}</span>
      <span title="댓글"><MessageSquare size={14} /><span className="sr-only">댓글 </span>{number(item.comments)}</span>
    </div>
    <div className={styles.row}>
      <Button variant="ghost" size="icon-sm" aria-pressed={marked} title={marked ? "보관함에서 삭제" : "보관함에 링크 저장"}
        aria-label={`${item.title} ${marked ? "저장 해제" : "저장"}`} onClick={() => toggle(item.id)}>
        {marked ? <BookmarkCheck size={15} /> : <Bookmark size={15} />}
      </Button>
      <Button variant="secondary" size="sm" disabled={!edit} onClick={edit} aria-label={`${item.title} 수정`}><Pencil size={13} />수정</Button>
    </div>
  </li>;
}

export function MyChannel({ id, canEdit, onSettings, onUpload, bookmarks, toggle }: {
  id: string; canEdit: boolean; onSettings: () => void; onUpload: () => void;
  bookmarks: string[]; toggle: (id: string) => void;
}) {
  const [request, setRequest] = useState({ page: "", q: "" });
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<ChannelPage>();
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const [privacy, setPrivacy] = useState("");
  const [editing, setEditing] = useState<ChannelVideo>();
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    youtubeApi.channel(id, request.page, request.q, controller.signal).then(result => {
      if (!controller.signal.aborted) setData(result);
    }).catch(cause => { if (!controller.signal.aborted) setError(message(cause)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [id, request]);

  function load(page: string, q = request.q) {
    if (page) heading.current?.scrollIntoView({ block: "start" });
    setNotice("");
    setError("");
    setLoading(true);
    setQuery(q);
    setRequest({ page, q });
  }

  function saved(updated: ChannelVideo) {
    setEditing(undefined);
    setNotice(`‘${updated.title}’ 저장 완료 · ${privacyLabels[updated.privacy]}`);
    setData(value => value && { ...value, items: value.items.map(item => item.id === updated.id ? updated : item) });
    if (editing?.privacy !== updated.privacy) {
      setLoading(true);
      setRequest({ ...request });
    }
  }

  if (!data) return <div className={styles.empty}>
    {error ? <><p className={styles.error} role="alert">{error}</p>
      <Button variant="secondary" onClick={() => load("")}>다시 시도</Button></> : <p role="status">채널과 업로드 영상을 불러오는 중…</p>}
  </div>;
  const filtered = data.items.filter(item => !privacy || item.privacy === privacy);
  return <>
    <section className={styles.panel}>
      <div className={styles.heading}>
        <div className={styles.identity}>
          <span aria-hidden="true">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {data.avatar ? <img src={data.avatar} referrerPolicy="no-referrer" alt="" /> : Array.from(data.title)[0]}
          </span>
          <div><h2><a className={styles.channel} href={`https://www.youtube.com/channel/${encodeURIComponent(id)}`}
            target="_blank" rel="noreferrer">{data.title}</a></h2><small>{data.handle || data.id}</small></div>
        </div>
        <div className={styles.row}>
          <Button variant="secondary" asChild><a href={`https://studio.youtube.com/channel/${encodeURIComponent(id)}`} target="_blank" rel="noreferrer">YouTube Studio <ExternalLink size={14} /></a></Button>
          <Button className={styles.primary} onClick={onUpload}><CloudUpload size={16} />영상 업로드</Button>
        </div>
      </div>
      <dl className={styles.stats}>
        <div><dt>구독자</dt><dd>{number(data.subscribers)}</dd></div>
        <div><dt>총 조회수</dt><dd>{number(data.views)}</dd></div>
        <div><dt>공개 영상</dt><dd>{number(data.public_videos)}</dd></div>
      </dl>
    </section>
    {!canEdit && <div className={styles.notice}>영상 정보를 수정하려면 채널 관리 권한을 허용해 주세요.
      <Button variant="secondary" onClick={onSettings}>계정 설정으로 이동</Button></div>}
    <div className={styles.heading} ref={heading}>
      <h2>내가 올린 영상</h2>
      <div className={styles.row}>
        <form className={styles.ownSearch} onSubmit={event => { event.preventDefault(); load("", query.trim()); }}>
          <SearchField placeholder="내 채널 영상 검색" aria-label="내 채널 영상 검색" maxLength={200} value={query} inputClassName="text-foreground" onChange={e => setQuery(e.target.value)} />
          <Button variant="secondary" disabled={loading}>검색</Button>
        </form>
        <NativeSelect aria-label="공개 범위 필터" value={privacy} onChange={e => setPrivacy(e.target.value)}>
          <option value="">모든 공개 범위</option>
          {Object.entries(privacyLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </NativeSelect>
        <Button variant="secondary" size="icon" disabled={loading} aria-label="목록 새로고침" title="목록 새로고침" onClick={() => load(request.page)}><RefreshCw size={15} /></Button>
      </div>
    </div>
    {request.q && <div className={styles.heading}><p>‘{request.q}’ 검색 결과</p>
      <Button variant="ghost" size="sm" onClick={() => load("", "")}>검색 지우기 <X size={14} /></Button>
    </div>}
    {notice && <p role="status">{notice}</p>}
    {loading ? <p className={styles.empty} role="status">영상 목록을 불러오는 중…</p>
    : error ? <p className={styles.error} role="alert">{error} <Button variant="secondary" onClick={() => load("", "")}>목록으로</Button></p>
    : filtered.length ? <ul className={styles.card}>
      {filtered.map(item => <VideoRow key={item.id} item={item} marked={bookmarks.includes(item.id)} toggle={toggle} edit={canEdit ? () => setEditing(item) : undefined} />)}
    </ul> : <p className={styles.empty}>{request.q || privacy ? "이 페이지에 조건과 일치하는 영상이 없습니다." : "표시할 업로드 영상이 없습니다."}</p>}
    {!loading && !error && (data.previous || data.next) && <div className={styles.row}>
      <Button variant="secondary" disabled={!data.previous} onClick={() => load(data.previous)}><ChevronLeft size={14} />이전</Button>
      <Button variant="secondary" disabled={!data.next} onClick={() => load(data.next)}>다음<ChevronRight size={14} /></Button>
    </div>}
    {editing && <EditVideo channel={data} video={editing} close={() => setEditing(undefined)} saved={saved} />}
  </>;
}
