"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUp,
  ArrowUpRight,
  Clapperboard,
  Film,
  History,
  Link2,
  LoaderCircle,
  MessageCircle,
  Paperclip,
  Play,
  RotateCcw,
  X,
} from "lucide-react";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useModelRegistry } from "@/lib/use-model-registry";
import { director } from "./client";
import { useChat, useSessions } from "./use-chat";
import { running, type VideoLink, type Job } from "./story";
import type { Studio } from "./use-project";
import "./studio.css";
import "./chat.css";

function activityDate(value: string) {
  return new Date(/(?:Z|[+-]\d{2}:\d{2})$/i.test(value) ? value : value + "Z");
}

const examples = [
  {
    title: "레퍼런스 분석",
    icon: Link2,
    text: "이 영상의 첫 3초와 전개 방식을 분석해서 다음 편에도 쓸 수 있는 포맷으로 만들어 줘.\n",
  },
  {
    title: "쇼츠 시리즈 기획",
    icon: Clapperboard,
    text: "매일 하나씩 새로운 상식을 소개하는 30초 쇼츠를 만들고 싶어. 의외의 질문으로 시작해 줘.",
  },
  {
    title: "인터뷰 편집",
    icon: Film,
    text: "인터뷰에서 가장 인상적인 답을 먼저 보여 주고, 그 이유가 드러나도록 짧은 영상으로 편집해 줘.",
  },
];

function Composer({
  studio,
  sent,
  active = true,
}: {
  studio?: Studio;
  sent: (id: string) => Promise<void>;
  active?: boolean;
}) {
  const project = studio?.value;
  const { models, error } = useModelRegistry();
  const options = models.filter(
    (m) => m.enabled && !m.unavailable_reason && /^openai\.(text|chat)\./.test(m.logical_alias),
  );
  const [choice, setChoice] = useState("");
  const alias =
    project?.model_alias ||
    choice ||
    options.find((m) => m.logical_alias === "openai.text.quality")?.logical_alias ||
    options[0]?.logical_alias ||
    "";
  const chat = useChat(studio?.api ?? director, project, sent);
  const input = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const blocked = chat.busy || !!studio?.locked;
  const enabled = chat.canSend && !blocked && !!alias;
  const hasMaterials = !!(
    chat.files.length ||
    chat.attached.length ||
    chat.links.some((l) => l.role === "material")
  );
  const previous = project?.jobs.find((j) => j.snapshot.chat_inputs?.materials.length || j.episodes.length);
  const previousIds = previous?.snapshot.chat_inputs?.materials ?? previous?.episodes[0]?.materials ?? [];
  const latest = project?.jobs[0];
  const failed =
    latest?.kind === "chat" && latest.state === "failed" && !latest.episodes.length
      ? latest.order
      : undefined;
  function fill(text: string) {
    chat.setText(text);
    input.current?.focus();
  }
  return (
    <div className="chat-compose">
      {failed && !chat.text && !hasMaterials && (
        <button
          type="button"
          className="chat-attach mb-2 inline-flex items-center gap-2"
          disabled={blocked}
          onClick={() => {
            chat.setRoles(Object.fromEntries((failed.links ?? []).map((link) => [link.url, link.role])));
            chat.setAttached(failed.materials ?? []);
            chat.setLimit(failed.limit ?? 3);
            fill(failed.text ?? "");
          }}
        >
          <RotateCcw size={14} /> 실패한 메시지 불러오기
        </button>
      )}
      <form
        className="chat-form"
        onSubmit={(event) => {
          event.preventDefault();
          if (enabled) void chat.submit(alias);
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          if (event.dataTransfer.files.length) {
            event.preventDefault();
            if (!blocked) chat.add(Array.from(event.dataTransfer.files));
          }
        }}
      >
        <Textarea
          aria-label="프로젝트 메시지"
          ref={input}
          rows={project ? 2 : 3}
          maxLength={6000}
          value={chat.text}
          placeholder={
            project
              ? "이어서 요청하거나 편집할 영상을 첨부하세요"
              : "만들고 싶은 영상을 설명하거나 영상 URL을 붙여 넣으세요"
          }
          onChange={(e) => chat.setText(e.target.value)}
          disabled={chat.busy}
          onKeyDown={(event) => {
            if (
              event.key === "Enter" &&
              !event.shiftKey &&
              !event.nativeEvent.isComposing &&
              event.nativeEvent.keyCode !== 229
            ) {
              event.preventDefault();
              if (enabled) event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        {(chat.links.length > 0 || hasMaterials) && (
          <div className="chat-links">
            {chat.links.map((link, i) => (
              <div key={link.url}>
                <Link2 size={15} />
                <span title={link.url}>{link.url}</span>
                <NativeSelect
                  disabled={chat.busy}
                  aria-label={`링크 ${i + 1} 용도`}
                  value={link.role}
                  onChange={(event) => {
                    const role = event.target.value as VideoLink["role"];
                    chat.setRoles((current) => ({ ...current, [link.url]: role }));
                  }}
                >
                  <option value="reference">참고 영상</option>
                  <option value="material">제작 소재</option>
                </NativeSelect>
                <button
                  type="button"
                  aria-label={`링크 ${i + 1} 삭제`}
                  disabled={chat.busy}
                  onClick={() => chat.setText(chat.text.replaceAll(link.url, ""))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
            {chat.attached.length > 0 && (
              <div>
                <Film size={16} />
                <span>이전 소재 {chat.attached.length}개</span>
                <button
                  aria-label="이전 소재 제거"
                  disabled={chat.busy}
                  type="button"
                  onClick={() => chat.setAttached([])}
                >
                  <X size={15} />
                </button>
              </div>
            )}
            {chat.files.map((file, i) => (
              <div key={i}>
                <Film size={16} />
                <span>{file.name}</span>
                <small>제작 소재</small>
                <button
                  type="button"
                  disabled={chat.busy}
                  aria-label={file.name + " 제거"}
                  onClick={() => chat.setFiles((current) => current.filter((f) => f !== file))}
                >
                  <X size={15} />
                </button>
              </div>
            ))}
          </div>
        )}
        <div className="chat-tools">
          <input
            ref={picker}
            hidden
            aria-label="영상 파일"
            type="file"
            multiple
            accept="video/*"
            onChange={(event) => {
              chat.add(Array.from(event.target.files ?? []));
              event.target.value = "";
            }}
          />
          <button
            className="chat-attach"
            type="button"
            aria-label="영상 첨부"
            title="영상 첨부"
            disabled={chat.busy}
            onClick={() => picker.current?.click()}
          >
            <Paperclip size={17} />
            <span>영상 첨부</span>
          </button>
          {previousIds.length > 0 && !chat.attached.length && (
            <button
              className="chat-attach"
              type="button"
              disabled={chat.busy}
              onClick={() => chat.setAttached(previousIds)}
            >
              <RotateCcw size={15} />
              이전 소재
            </button>
          )}
          {!project && (
            <NativeSelect
              aria-label="기획 모델"
              value={alias}
              disabled={chat.busy}
              onChange={(e) => setChoice(e.target.value)}
            >
              {!alias && <option value="">모델 선택</option>}
              {options.map((m) => (
                <option key={m.logical_alias} value={m.logical_alias}>
                  {m.exact_model_id}
                </option>
              ))}
            </NativeSelect>
          )}
          {hasMaterials && (
            <NativeSelect
              aria-label="대화 최대 제작 편수"
              disabled={chat.busy}
              value={chat.limit}
              onChange={(e) => chat.setLimit(Number(e.target.value))}
            >
              {[1, 2, 3, 4, 5].map((n) => (
                <option key={n} value={n}>
                  최대 {n}편
                </option>
              ))}
            </NativeSelect>
          )}
          <button
            className="chat-send"
            disabled={!enabled}
            type="submit"
            aria-label="메시지 보내기"
            title="보내기 (Enter)"
          >
            {blocked ? <LoaderCircle size={20} className="spin" /> : <ArrowUp size={23} />}
          </button>
        </div>
      </form>
      {(chat.error || (!project && error)) && <p role="alert">{chat.error || error}</p>}
      {active && (
        <p className="chat-caption">
          {hasMaterials
            ? "편집 권한이 있는 소재만 첨부해 주세요. 전송하면 자동 제작을 시작합니다."
            : chat.links.length
              ? "참고 영상은 포맷 학습에만 사용해요. 편집할 링크는 제작 소재로 바꿔 주세요."
              : project
                ? "Enter로 전송 · Shift + Enter로 줄바꿈"
                : "메시지를 보내면 새 프로젝트가 시작돼요."}{" "}
          {hasMaterials || chat.links.length
            ? "샘플 화면과 음성을 OpenAI로 전송하며 사용료가 발생합니다."
            : "OpenAI 사용료가 발생합니다."}
        </p>
      )}
      {!project && !chat.text && !hasMaterials && (
        <div className="chat-examples">
          {examples.map(({ icon: Icon, text, title }) => (
            <button key={title} type="button" onClick={() => fill(text)}>
              <Icon size={16} />
              {title}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProjectIndex() {
  const router = useRouter();
  const { items, error } = useSessions(director);
  return (
    <div className="view-page director">
      <div className="chat-home">
        <header>
          <div className="chat-mark" aria-hidden="true">
            <Play fill="currentColor" size={23} />
          </div>
          <h2>어떤 영상을 만들까요?</h2>
          <p>아이디어부터 참고 영상까지, 한 대화에서 기획하고 편집하세요.</p>
        </header>
        <Composer
          sent={async (id) => {
            router.push("/projects/" + id);
          }}
        />
        {error && <p role="alert">{error}</p>}
        {!items && !error && <p role="status">최근 대화 불러오는 중…</p>}
        {!!items?.length && (
          <section className="chat-recent">
            <h3>
              <History size={16} />
              최근 대화
            </h3>
            {items.map((item) => (
              <Link href={"/projects/" + item.id} key={item.id} className="chat-session">
                <MessageCircle size={17} />
                <strong>{item.name}</strong>
                <small>
                  {item.active_job_id
                    ? "진행 중"
                    : item.last_activity
                      ? activityDate(item.last_activity).toLocaleDateString("ko-KR", {
                          month: "short",
                          day: "numeric",
                        })
                      : "v" + item.revision}
                </small>
                <ArrowUpRight size={16} />
              </Link>
            ))}
          </section>
        )}
      </div>
    </div>
  );
}

function Turn({ job, studio, open }: { job: Job; studio: Studio; open: (id: string) => void }) {
  const labels = {
    learn: "포맷 학습",
    produce: "자동 제작",
    revise: "구간 수정",
    replan: "구성 변경",
    chat: "대화",
  };
  const text =
    job.order.text || job.order.feedback || job.order.brief || (job.kind === "chat" ? "" : labels[job.kind]);
  return (
    <article className="chat-turn">
      <div className="chat-user">
        {text}
        {job.order.links?.map((link, i) => (
          <small key={link.url}>
            링크 {i + 1} · {link.role === "reference" ? "참고 영상" : "제작 소재"}
          </small>
        ))}
        {job.order.materials?.map((id, i) => (
          <small key={id}>
            첨부 · {studio.assets.clips.find((c) => c.id === id)?.name ?? "소재 " + (i + 1)}
          </small>
        ))}
      </div>
      <div className="chat-answer">
        <div className="chat-byline">
          <Play size={13} fill="currentColor" />
          Frameflow{" "}
          <small>
            {activityDate(job.created_at).toLocaleString("ko-KR", {
              month: "short",
              day: "numeric",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </small>
        </div>
        {job.state === "failed" ? (
          <p role="alert">{job.summary} 다시 보낼 때는 모델 사용료가 발생할 수 있어요.</p>
        ) : (
          <div className="chat-copy">
            {job.state === "planning" && <LoaderCircle className="spin" size={15} />}
            {job.summary}
          </div>
        )}
        {job.snapshot.result_prompt && (
          <details>
            <summary>이 대화에서 정리한 제작 지침</summary>
            <p className="whitespace-pre-wrap">{job.snapshot.result_prompt}</p>
          </details>
        )}
        {job.episodes.map((e) => (
          <button type="button" key={e.run_id} className="director-row" onClick={() => open(e.run_id)}>
            <Film size={18} />
            <strong className="flex-1">{e.plan.title}</strong>
            <small>{e.artifact_id ? "영상 보기" : running(e) ? e.progress + "%" : "실행 확인"}</small>
            <ArrowUpRight size={16} />
          </button>
        ))}
      </div>
    </article>
  );
}

export function Conversation({
  studio,
  open,
  active,
}: {
  studio: Studio;
  open: (id: string) => void;
  active: boolean;
}) {
  const jobs = studio.value.jobs;
  const lastId = jobs[0]?.id;
  const lastState = jobs[0]?.state;
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active && log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [active, lastId, lastState]);
  return (
    <div className="chat-thread" hidden={!active}>
      <div ref={log} className="chat-log" role="log" aria-label="프로젝트 대화">
        {jobs.length === 0 && <p>{studio.value.prompt || "만들고 싶은 영상에 대해 이야기해 주세요."}</p>}
        {jobs.toReversed().map((job) => (
          <Turn job={job} key={job.id} open={open} studio={studio} />
        ))}
      </div>
      <Composer
        active={active}
        studio={studio}
        sent={async () => {
          await studio.reload();
          void studio.loadAssets();
        }}
      />
    </div>
  );
}
