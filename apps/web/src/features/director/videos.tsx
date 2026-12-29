"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { Film, Play, Scissors } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { rangeIssue, roleNames, running, time, timeline, type Episode, type Job } from "./story";
import type { Studio } from "./use-project";

function Review({ studio, item, select }: { studio: Studio; item: Episode; select: (id: string) => void }) {
  const { locked, api, assets, act, submit, value } = studio;
  const player = useRef<HTMLVideoElement>(null);
  const scenes = timeline(item);
  const [start, setStart] = useState(0);
  const [end, setEnd] = useState(scenes[0].end);
  const [feedback, setFeedback] = useState("");
  const [reference, setReference] = useState("");
  const [font, setFont] = useState("");
  const [remember, setRemember] = useState(true);
  const error = rangeIssue(item, start, end);
  function jump(a: number, b: number) {
    setStart(a);
    setEnd(b);
    if (player.current) {
      player.current.pause();
      player.current.currentTime = a / 1000;
    }
  }
  function mark() {
    return Math.round((player.current?.currentTime ?? 0) * 1000);
  }
  return (
    <article className="director-review">
      <div className="director-between">
        <strong>{item.plan.title}</strong>
        {value.workflow_id && (
          <Link href={"/workflows/" + value.workflow_id + "/versions/" + item.version}>
            Workflow v{item.version} ↗
          </Link>
        )}
      </div>
      <p>{item.plan.angle}</p>
      <div className="director-monitor">
        <div>
          {item.artifact_id ? (
            <video
              controls
              playsInline
              ref={player}
              src={api.content(item.artifact_id)}
              aria-label={item.plan.title}
            />
          ) : (
            <div className="director-empty">
              {running(item) ? (
                <>
                  <progress value={item.progress} max={100} />
                  {item.progress}%
                </>
              ) : (
                item.status
              )}
            </div>
          )}
          {item.error && <p role="alert">{item.error}</p>}
        </div>
        <div className="director-scenes">
          {scenes.map((s) => (
            <button
              key={s.start}
              aria-pressed={start < s.end && end > s.start}
              onClick={() => jump(s.start, s.end)}
            >
              <b>{roleNames[s.role]}</b>{" "}
              <small>
                {time(s.start)} – {time(s.end)}
              </small>
              <strong>{s.caption}</strong>
              <span>{s.reason}</span>
              <small>
                {assets.clips.find((c) => c.id === s.sourceId)?.name ?? "소재 " + (s.source + 1)} · 원본{" "}
                {time(s.start_ms)} · {s.look.zoom}×
              </small>
              {s.rules.map((id) => (
                <small key={id}>적용 · {value.rules.find((r) => r.id === id)?.rule}</small>
              ))}
            </button>
          ))}
        </div>
      </div>
      {item.artifact_id && (
        <fieldset className="director-correction" disabled={locked}>
          <h4>
            <Scissors size={15} />
            선택 구간 수정
          </h4>
          <div className="director-times">
            <label>
              시작 (초)
              <Input
                type="number"
                min={0}
                step={0.001}
                value={start / 1000}
                onChange={(e) => setStart(Math.round(Number(e.target.value) * 1000))}
              />
            </label>
            <Button size="sm" variant="secondary" onClick={() => setStart(mark())}>
              현재 위치부터
            </Button>
            <label>
              끝 (초)
              <Input
                type="number"
                min={0}
                step={0.001}
                value={end / 1000}
                onChange={(e) => setEnd(Math.round(Number(e.target.value) * 1000))}
              />
            </label>
            <Button
              size="sm"
              variant="secondary"
              onClick={() => setEnd(Math.min(mark(), scenes[scenes.length - 1].end))}
            >
              현재 위치까지
            </Button>
          </div>
          {error && <p role="alert">{error}</p>}
          <Textarea
            aria-label="구간 피드백"
            rows={2}
            placeholder="예) 정체를 밝히는 순간에 화면을 확대하고 검은 테두리로 자막을 강조해 줘"
            maxLength={1500}
            value={feedback}
            onChange={(e) => setFeedback(e.target.value)}
          />
          <p>화면 확대와 초점, 한 줄 자막의 문구·색·크기·위치·검정 외곽선을 바꿀 수 있어요.</p>
          <div className="director-pair">
            <NativeSelect aria-label="강조 글꼴" value={font} onChange={(e) => setFont(e.target.value)}>
              <option value="">현재 글꼴 유지</option>
              {assets.fonts.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </NativeSelect>
            <Input
              placeholder="참고 영상 URL (선택)"
              aria-label="피드백 참고 영상 URL"
              type="url"
              value={reference}
              onChange={(e) => setReference(e.target.value)}
            />
          </div>
          <div className="director-between">
            <label className="director-check">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
              다음 편의 비슷한 장면에도 활용
            </label>
            <Button
              className="director-primary"
              disabled={!!error || !feedback.trim()}
              onClick={() =>
                void act(async () => {
                  const ref = reference.trim() ? await api.importReference(reference) : null;
                  await submit({
                    kind: "revise",
                    run_id: item.run_id,
                    start_ms: start,
                    end_ms: end,
                    feedback,
                    remember,
                    font_id: font || null,
                    reference: ref,
                  });
                  if (ref) void studio.loadAssets();
                  select("");
                })
              }
            >
              수정본 만들기
            </Button>
          </div>
        </fieldset>
      )}
    </article>
  );
}

const action = { produce: "자동 제작", learn: "포맷 학습", revise: "구간 수정" };

function History({ job, select, selected }: { job: Job; select: (id: string) => void; selected: string }) {
  return (
    <article className="director-history">
      <div className="director-between">
        <strong>
          {action[job.kind]} · 지침 v{job.snapshot.revision}
        </strong>
        <small>{new Date(job.created_at).toLocaleString("ko-KR")}</small>
      </div>
      {job.order.feedback && <p>“{job.order.feedback}”</p>}
      {job.order.brief && <p>{job.order.brief}</p>}
      {job.state === "failed" ? (
        <p role="alert">{job.summary}</p>
      ) : (
        job.kind !== "learn" && <p>{job.summary}</p>
      )}
      {job.episodes.map((item) => (
        <button
          className="director-row"
          key={item.run_id}
          aria-pressed={selected === item.run_id}
          onClick={() => select(item.run_id)}
        >
          <Play size={15} />
          <strong className="flex-1">{item.plan.title}</strong>
          <small>{item.artifact_id ? "검수하기" : running(item) ? item.progress + "%" : item.status}</small>
        </button>
      ))}
      <details>
        <summary>
          제작 기록 · {job.snapshot.model}
          {job.cost.call_count
            ? job.cost.amount_usd === null
              ? " · 비용 미확정"
              : " · $" + job.cost.amount_usd
            : ""}
        </summary>
        {job.kind === "learn" && <p className="whitespace-pre-wrap">{job.summary}</p>}
        <p className="whitespace-pre-wrap">{job.snapshot.format_prompt}</p>
      </details>
    </article>
  );
}

export function Productions({
  studio,
  selected,
  select,
  active,
}: {
  studio: Studio;
  selected: string;
  select: (id: string) => void;
  active: boolean;
}) {
  const jobs = studio.value.jobs;
  const episodes = jobs.flatMap((j) => j.episodes);
  const item = episodes.find((e) => e.run_id === selected) ?? episodes[0];
  const batch = jobs.find((j) => j.episodes.includes(item))?.episodes ?? [];
  const review = useRef<HTMLDivElement>(null);
  const open = (id: string) => {
    select(id);
    review.current?.scrollIntoView({ block: "start" });
  };
  return (
    <div className="director-stack" ref={review}>
      {item && active && (
        <section className="director-block">
          {batch.length > 1 && (
            <NativeSelect
              aria-label="같이 제작한 영상"
              value={item.run_id}
              onChange={(e) => select(e.target.value)}
            >
              {batch.map((episode, i) => (
                <option key={episode.run_id} value={episode.run_id}>
                  {i + 1} / {batch.length} · {episode.plan.title}
                </option>
              ))}
            </NativeSelect>
          )}
          <Review studio={studio} item={item} key={item.run_id} select={select} />
        </section>
      )}
      <section className="director-block">
        <h3>
          제작 기록 <small>완성본 {episodes.filter((e) => e.artifact_id).length}편</small>
        </h3>
        {!jobs.length && (
          <div className="director-empty">
            <Film size={32} />
            <strong>여기에 첫 편이 나타납니다</strong>
            <p>
              같은 주제의 영상을 모아 넣으면 핵심 장면을 골라 원음과 강조 자막이 있는 세로 영상을 만듭니다.
            </p>
          </div>
        )}
        {jobs.map((job) => (
          <History key={job.id} job={job} selected={item?.run_id ?? ""} select={open} />
        ))}
      </section>
    </div>
  );
}
