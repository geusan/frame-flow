"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Bookmark, CloudUpload, LayoutDashboard, Settings, Search, Sparkles, SquarePlay, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ChannelSwitcher } from "./accounts";
import { accountsKey, notifyOtherTabs, youtubeApi } from "./api";
import { MyChannel } from "./channel";
import { Discover } from "./discover";
import { Generate } from "./generate";
import { VideoLibrary } from "./library";
import { Publish } from "./publish";
import { message, parseBookmarks, type Account, type ConnectedChannel, type Video } from "./model";
import styles from "./youtube.module.css";

const savedKey = "frameflow.youtube.bookmarks.v1";
export function YouTubeWorkspace({ initialAsset }: { initialAsset?: string }) {
  const router = useRouter();
  const [tab, setTab] = useState(initialAsset ? "upload" : "channel");
  const [account, setAccount] = useState<Account>();
  const [manager, setManager] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [stale, setStale] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [saved, setSaved] = useState<string[]>([]);
  const [inspiration, setInspiration] = useState<Video>();
  const [asset, setAsset] = useState(initialAsset);
  const channel = account?.channel;
  const settingsUrl = tab === "upload" && asset
    ? `/settings?youtubeAsset=${encodeURIComponent(asset)}#youtube-accounts` : "/settings#youtube-accounts";
  const openSettings = () => router.push(settingsUrl);

  useEffect(() => {
    function read() {
      try { setSaved(parseBookmarks(localStorage.getItem(savedKey))); }
      catch { setNotice("브라우저의 로컬 저장소를 사용할 수 없습니다."); }
    }
    read();
    function sync(event: StorageEvent) {
      if (event.key === savedKey || !event.key) read();
      if (event.key === accountsKey) setStale(true);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    youtubeApi.status(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setAccount(data);
      setStale(false);
    }).catch(cause => { if (!controller.signal.aborted) setNotice(message(cause)); });
    function disconnected() {
      setManager(false);
      setInspiration(undefined);
      setNotice("선택한 채널의 인증이 만료되었습니다. 설정에서 해당 계정을 다시 연결해 주세요.");
      setAttempt(n => n + 1);
      notifyOtherTabs();
    }
    window.addEventListener("youtube:disconnected", disconnected);
    return () => { controller.abort(); window.removeEventListener("youtube:disconnected", disconnected); };
  }, [attempt]);

  function toggle(id: string) {
    const next = saved.includes(id) ? saved.filter(value => value !== id) : [id, ...saved];
    try {
      localStorage.setItem(savedKey, JSON.stringify(next));
      setSaved(next);
    } catch { setNotice("이 브라우저에 링크를 저장하지 못했습니다."); }
  }

  async function switchChannel(target: ConnectedChannel) {
    if (busy || uploading) return;
    setBusy(true);
    try {
      const data = await youtubeApi.selectChannel(target.id);
      setNotice(`‘${target.title}’ 채널로 전환했습니다.`);
      setInspiration(undefined);
      setAccount(data);
      setStale(false);
      notifyOtherTabs();
    } catch (cause) {
      setNotice(message(cause));
      setAttempt(n => n + 1);
    } finally { setManager(false); setBusy(false); }
  }

  function selectVideo(id: string) {
    setAsset(id);
    setTab("upload");
  }

  return <div className={`view-page ${styles.page}`}>
    <Tabs value={tab} onValueChange={setTab} className={styles.workspace}>
      <div className={styles.bar}>
        <TabsList aria-label="YouTube 작업" className={styles.tabs}>
          <TabsTrigger value="channel"><LayoutDashboard />내 채널</TabsTrigger>
          <TabsTrigger value="create"><Sparkles />영상 생성</TabsTrigger>
          <TabsTrigger value="upload"><CloudUpload />업로드</TabsTrigger>
          <TabsTrigger value="search"><Search />영상 찾기</TabsTrigger>
          <TabsTrigger value="saved"><Bookmark />보관함 <span>{saved.length}</span></TabsTrigger>
        </TabsList>
        {(channel || tab !== "channel") && <div className={styles.row}>
          {channel ? <ChannelSwitcher current={channel} channels={account.channels} busy={busy || uploading}
            open={manager} onOpen={setManager} settingsUrl={settingsUrl} onSelect={target => void switchChannel(target)} />
            : <Button variant="secondary" asChild><Link href={settingsUrl}><Settings size={16} />계정 설정</Link></Button>}
        </div>}
      </div>

      {stale && <div className={styles.notice} role="status">다른 탭에서 YouTube 계정이 변경되었습니다.
        <Button variant="secondary" size="sm" disabled={busy || uploading} onClick={() => {
          setInspiration(undefined); setNotice(""); setAttempt(n => n + 1);
        }}>계정 새로고침</Button>
      </div>}
      {notice && <div className={styles.notice} role="status">{notice}
        {!account && <Button size="sm" variant="secondary" onClick={() => { setAttempt(n => n + 1); setNotice(""); }}>다시 시도</Button>}
        <Button size="icon-sm" variant="ghost" onClick={() => setNotice("")} aria-label="알림 닫기"><X size={14} /></Button>
      </div>}

      <TabsContent value="channel" className={styles.pane}>
        {channel ? <MyChannel key={channel.id} id={channel.id} canEdit={account.can_edit} bookmarks={saved} toggle={toggle}
          onSettings={openSettings} onUpload={() => setTab("upload")} />
        : !account ? !notice && <p role="status">계정 연결 상태를 확인하고 있습니다…</p> : <>
          <section className={`${styles.panel} ${styles.welcome}`}>
            <div className={styles.identity}>
              <span><SquarePlay size={26} /></span>
              <div>
                <h2>내 YouTube 채널 관리</h2>
                <p>설정에서 계정을 연결하면 채널별 구독자와 조회수를 확인하고 영상을 관리할 수 있습니다.</p>
              </div>
            </div>
            <div className={styles.row}>
              <Button size="lg" className={styles.primary} asChild><Link href={settingsUrl}><Settings size={16} />YouTube 계정 설정</Link></Button>
            </div>
          </section>
          <VideoLibrary recent onSelect={selectVideo} />
        </>}
      </TabsContent>
      <Discover key={channel?.id} mode={tab} saved={saved} toggle={toggle} channel={channel} onSettings={openSettings}
        onGenerate={video => { setInspiration(video); setTab("create"); }} onSelect={selectVideo} />
      <TabsContent value="create" forceMount className={styles.pane}>
        <Generate active={tab === "create"} reference={inspiration} remove={() => setInspiration(undefined)} onSelect={selectVideo} />
      </TabsContent>
      <TabsContent value="upload" forceMount className={styles.pane}>
        <Publish onUploading={setUploading} onManage={() => setManager(true)} blocked={stale || busy} active={tab === "upload"} channel={channel} assetId={asset} onSelect={setAsset} onSettings={openSettings} />
      </TabsContent>
      <footer className={styles.footer}>
        <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube 서비스 약관</a>
        <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google 개인정보처리방침</a>
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">Google 권한 관리</a>
      </footer>
    </Tabs>
  </div>;
}
