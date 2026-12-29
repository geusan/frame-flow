import Link from "next/link";
import { Check, ChevronDown, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { channelLabel, type ConnectedChannel } from "./model";
import styles from "./youtube.module.css";

type Props = {
  current: ConnectedChannel;
  channels: ConnectedChannel[];
  busy: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  settingsUrl: string;
  onSelect: (channel: ConnectedChannel) => void;
};

export function Avatar({ channel }: { channel: ConnectedChannel }) {
  return <span className={styles.avatar} aria-hidden="true">
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {channel.avatar ? <img src={channel.avatar} alt="" referrerPolicy="no-referrer" /> : Array.from(channel.title)[0]}
  </span>;
}

export function ChannelSwitcher({ current, channels, busy, open, onOpen, settingsUrl, onSelect }: Props) {
  return <>
    <Button variant="secondary" className={styles.switcher} disabled={busy} aria-haspopup="dialog"
      aria-label={`채널 전환 · ${channelLabel(current)} · ${channels.length}개 채널`} onClick={() => onOpen(true)}>
      <Avatar channel={current} />
      <strong>{current.title}</strong>
      <span>{channels.length}</span><ChevronDown size={15} />
    </Button>
    <Dialog open={open} onOpenChange={value => { if (!busy) onOpen(value); }}>
      <DialogContent showCloseButton={!busy} className={styles.dialog}>
        <DialogTitle>채널 전환 · {channels.length}</DialogTitle>
        <DialogDescription>관리할 채널을 선택하세요. 선택한 채널에서 영상을 수정하고 업로드합니다.</DialogDescription>
        <ul className={styles.accounts} aria-busy={busy}>
          {channels.map(channel => {
            const active = current.id === channel.id;
            const label = channelLabel(channel);
            return <li key={channel.id} data-current={active}>
              <Button variant="ghost" className={styles.account} aria-pressed={active}
                aria-label={`${label} ${active ? "사용 중" : "전환"}`} disabled={busy || active} onClick={() => onSelect(channel)}>
                <Avatar channel={channel} />
                <span><strong>{channel.title}</strong><small>{channel.handle || channel.id}</small></span>
                {active ? <span className={styles.selected}><Check size={14} />사용 중</span> : <span>전환</span>}
              </Button>
            </li>;
          })}
        </ul>
        <Button variant="secondary" asChild><Link href={settingsUrl}><Settings size={15} />YouTube 계정 설정</Link></Button>
      </DialogContent>
    </Dialog>
  </>;
}
