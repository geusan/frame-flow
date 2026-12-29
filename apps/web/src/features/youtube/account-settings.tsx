"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Plus, SquarePlay, Unlink } from "lucide-react";
import { ConfirmAction } from "@/components/shared/confirm-action";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Avatar } from "./accounts";
import { accountsKey, notifyOtherTabs, youtubeApi } from "./api";
import { channelLabel, message, type Account, type ConnectedChannel } from "./model";
import styles from "./youtube.module.css";

const pendingKey = "frameflow.youtube.pending-asset";
const authErrors: Record<string, string> = {
  denied: "Google 계정 연결을 취소했습니다.",
  "no-channel": "해당 계정에 YouTube 채널이 없습니다. 채널을 만든 뒤 다시 연결해 주세요.",
  permissions: "YouTube Data API 사용 설정과 채널 관리 권한을 확인해 주세요.",
  expired: "인증 요청이 만료되었습니다. 같은 브라우저에서 다시 연결해 주세요.",
  failed: "계정을 연결할 수 없습니다. OAuth 설정을 확인해 주세요.",
};

export function YouTubeAccountSettings({ auth, asset }: { auth?: string; asset?: string }) {
  const [account, setAccount] = useState<Account>();
  const [dialog, setDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [uploadAsset, setUploadAsset] = useState(asset);
  const [notice, setNotice] = useState(auth && Object.hasOwn(authErrors, auth) ? authErrors[auth] : "");
  const [error, setError] = useState("");
  const authHandled = useRef(false);
  const channel = account?.channel;

  useEffect(() => {
    const controller = new AbortController();
    youtubeApi.status(controller.signal).then(data => {
      if (controller.signal.aborted) return;
      setAccount(data);
      setError("");
      if (!auth || authHandled.current) return;
      authHandled.current = true;
      const pending = sessionStorage.getItem(pendingKey);
      sessionStorage.removeItem(pendingKey);
      window.history.replaceState(null, "", "/settings#youtube-accounts");
      if (pending && /^[\w-]{1,64}$/.test(pending)) setUploadAsset(pending);
      if (auth !== "connected") return;
      notifyOtherTabs();
      if (!data.channel) {
        setError("연결 세션을 찾지 못했습니다. 웹과 API의 호스트 및 쿠키 설정을 확인해 주세요.");
      } else if (pending && /^[\w-]{1,64}$/.test(pending)) {
        window.location.replace("/youtube?asset=" + encodeURIComponent(pending));
      } else {
        setNotice(`‘${data.channel.title}’ 채널을 연결했습니다.`);
      }
    }).catch(cause => { if (!controller.signal.aborted) setError(message(cause)); });
    function sync(event: StorageEvent) {
      if (event.key === accountsKey) { setNotice(""); setAttempt(n => n + 1); }
    }
    window.addEventListener("storage", sync);
    return () => { controller.abort(); window.removeEventListener("storage", sync); };
  }, [auth, attempt]);

  async function connect() {
    setBusy(true);
    try {
      const url = await youtubeApi.authorize();
      if (uploadAsset) sessionStorage.setItem(pendingKey, uploadAsset);
      else sessionStorage.removeItem(pendingKey);
      window.location.assign(url);
    } catch (cause) { setError(message(cause)); setBusy(false); setDialog(false); }
  }

  async function disconnect(target: ConnectedChannel) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      const revoked = await youtubeApi.disconnect(target.id);
      notifyOtherTabs();
      setAccount(await youtubeApi.status());
      setError("");
      setNotice(revoked ? `‘${target.title}’ 연결을 해제했습니다.`
        : `‘${target.title}’의 연결 정보를 삭제했습니다. Google 계정에서도 접근 권한을 확인해 주세요.`);
    } catch (cause) { setError(message(cause)); }
    finally { setBusy(false); }
  }

  return <Card id="youtube-accounts" className={styles.connections}>
    <div className={styles.heading}>
      <div className={styles.connectionTitle}>
        <span><SquarePlay size={20} /></span>
        <div>
          <h3>YouTube 계정{account && ` · ${account.channels.length}개`}</h3>
          <p>{!account ? "계정 연결 상태를 확인합니다." : channel
            ? "YouTube 메뉴에서 관리할 채널을 선택하세요."
            : "영상 관리와 업로드에 사용할 Google 계정을 연결하세요."}</p>
        </div>
      </div>
      <div className={styles.row}>
        {(channel || uploadAsset) && <Button variant="secondary" asChild>
          <Link href={uploadAsset ? `/youtube?asset=${encodeURIComponent(uploadAsset)}` : "/youtube"}>
            {uploadAsset ? "업로드로 돌아가기" : "채널 관리"}<ArrowRight size={15} />
          </Link>
        </Button>}
        <Button className={styles.primary} disabled={!account || busy} onClick={() => setDialog(true)}><Plus size={15} />계정 추가</Button>
      </div>
    </div>
    {notice && <p role="status">{notice}</p>}
    {error && <div className={styles.row}><p role="alert" className={styles.error}>{error}</p>
      <Button size="sm" variant="secondary" onClick={() => setAttempt(n => n + 1)}>다시 시도</Button>
    </div>}
    {channel && <ul aria-label="연결된 YouTube 계정" aria-busy={busy}>
      {account.channels.map(item => {
        const label = channelLabel(item);
        return <li key={item.id}>
          <Avatar channel={item} />
          <div><strong>{item.title}</strong><small>{item.handle || item.id}</small></div>
          {item.id === channel.id && <span className={styles.selected}><Check size={14} />사용 중</span>}
          <ConfirmAction title="YouTube 연결 해제"
            description={`‘${label}’의 연결 정보를 삭제하고 Google에 권한 취소를 요청합니다. 같은 Google 계정에 속한 다른 채널은 재인증이 필요할 수 있습니다. 영상과 보관한 링크는 유지됩니다.`}
            confirmLabel="연결 해제" onConfirm={() => disconnect(item)}
            trigger={<Button variant="secondary" size="sm" disabled={busy} title="연결 해제" aria-label={`${label} 연결 해제`}><Unlink size={14} /><span>연결 해제</span></Button>} />
        </li>;
      })}
    </ul>}
    {channel && <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">Google 권한 관리</a>}
    <Dialog open={dialog} onOpenChange={setDialog}>
      <DialogContent showCloseButton className={styles.dialog}>
        <DialogTitle>{channel ? "YouTube 계정 추가" : "YouTube 계정 연결"}</DialogTitle>
        <DialogDescription className="mt-2 text-sm leading-6">
          {channel && `기존 연결은 유지됩니다. 추가한 채널로 전환하며, 이미 연결된 채널은 인증 정보만 갱신합니다. `}
          YouTube Data API로 내 채널과 비공개 영상을 조회합니다. 직접 저장하거나 업로드할 때만 채널에 변경 사항을 반영합니다.
        </DialogDescription>
        {account?.configured ? <>
          <p>Google에서 채널 조회, 영상 정보 수정과 업로드를 위한 관리 권한을 허용해 주세요. <a href="https://www.youtube.com/t/terms" target="_blank" rel="noreferrer">YouTube 서비스 약관</a>과 <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">Google 개인정보처리방침</a>이 적용됩니다.</p>
          <p>서버에 인증 정보를 암호화해 보관합니다. 연결을 해제하면 인증 정보를 삭제합니다. 보관한 링크는 이 브라우저에서 개별 삭제할 수 있습니다.</p>
          <Button className={styles.primary} disabled={busy} onClick={() => void connect()}>{busy ? "연결 중…" : "Google에서 계속"}</Button>
        </> : account ? <>
          <h3>최초 설정</h3>
          <ol>
            <li><a href="https://console.cloud.google.com/apis/library/youtube.googleapis.com" target="_blank" rel="noreferrer">Google Cloud</a>에서 YouTube Data API v3를 사용 설정하세요.</li>
            <li><a href="https://console.cloud.google.com/auth/clients" target="_blank" rel="noreferrer">웹 애플리케이션용 OAuth 클라이언트</a>를 만들고 아래 리디렉션 URI를 등록하세요.<code>{account.redirect_uri}</code></li>
            <li>프로젝트의 .env에 아래 두 값을 입력하세요.<code>YOUTUBE_CLIENT_ID<br />YOUTUBE_CLIENT_SECRET</code></li>
            <li>API를 다시 시작하세요. Docker를 사용한다면 다음 명령으로 설정을 적용하세요.<code>docker compose up -d --no-deps api</code></li>
          </ol>
          <Button variant="secondary" onClick={() => { setAttempt(n => n + 1); setDialog(false); }}>설정 다시 확인</Button>
        </> : <p>API 연결 상태를 먼저 확인해 주세요.</p>}
      </DialogContent>
    </Dialog>
  </Card>;
}
