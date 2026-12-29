"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Brain,
  Clapperboard,
  FileVideo,
  Film,
  Link2,
  Plus,
  RefreshCw,
  UploadCloud,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { PageHeader } from "@/components/shared/page-header";
import { useModelRegistry } from "@/lib/use-model-registry";
import { director } from "./client";
import { roleNames, time, type Header, type Settings, type RuleState } from "./story";
import { useProject, message, type Choice, type Studio } from "./use-project";
import { Productions } from "./videos";
import "./studio.css";

function FormatForm({
  initial,
  disabled,
  save,
}: {
  initial?: Header;
  disabled: boolean;
  save: (settings: Settings) => void;
}) {
  const { models, error } = useModelRegistry();
  const options = models.filter(
    (m) => m.enabled && !m.unavailable_reason && /^openai\.(text|chat)\./.test(m.logical_alias),
  );
  const [name, setName] = useState(initial?.name ?? "");
  const [alias, setAlias] = useState(initial?.model_alias ?? "");
  const [prompt, setPrompt] = useState(
    initial?.prompt ?? "핵심 장면으로 호기심을 유발하고, 맥락을 보존하며 결말을 보여준다.",
  );
  const model =
    alias ||
    options.find((m) => m.logical_alias === "openai.text.quality")?.logical_alias ||
    options[0]?.logical_alias ||
    "";
  return (
    <form
      className="director-block"
      onSubmit={(e) => {
        e.preventDefault();
        save({ name: name.trim(), prompt, model_alias: model });
      }}
    >
      <h3>{initial ? "기본 제작 지침" : "새 프로젝트"}</h3>
      <label>
        프로젝트 이름
        <Input
          placeholder="예) 하루 한 문장 일본어"
          maxLength={100}
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </label>
      <label>
        영상 포맷 프롬프트
        <Textarea
          rows={initial ? 10 : 4}
          maxLength={6000}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
        />
      </label>
      <label>
        기획 모델
        <NativeSelect value={model} onChange={(e) => setAlias(e.target.value)}>
          {!options.some((m) => m.logical_alias === model) && (
            <option value={model} disabled>
              {model || "사용 가능한 모델 없음"}
            </option>
          )}
          {options.map((m) => (
            <option value={m.logical_alias} key={m.logical_alias}>
              {m.exact_model_id} · {m.logical_alias}
            </option>
          ))}
        </NativeSelect>
      </label>
      {error && <p role="alert">{error}</p>}
      <Button
        className="director-primary"
        disabled={disabled || !name.trim() || !options.some((m) => m.logical_alias === model)}
      >
        {initial ? (
          "변경 사항 저장"
        ) : (
          <>
            <Plus size={16} />
            프로젝트 만들기
          </>
        )}
      </Button>
    </form>
  );
}

export function ProjectIndex() {
  const router = useRouter();
  const [items, setItems] = useState<Header[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    director
      .list(controller.signal)
      .then(setItems)
      .catch((e) => {
        if (!controller.signal.aborted) setError(message(e));
      });
    return () => controller.abort();
  }, []);
  async function create(data: Settings) {
    setBusy(true);
    setError("");
    try {
      const item = await director.create(data);
      router.push("/projects/" + item.id);
    } catch (e) {
      setError(message(e));
      setBusy(false);
    }
  }
  return (
    <div className="view-page director">
      <div className="director-inner">
        <PageHeader
          title="제작 프로젝트"
          description="같은 포맷으로 만들 영상과 제작 경험을 한곳에 모으세요."
        />
        {error && <p role="alert">{error}</p>}
        <div className="director-grid">
          <FormatForm disabled={busy} save={create} />
          <section className="director-block">
            <h3>
              내 프로젝트 <small>{items?.length}</small>
            </h3>
            {!items && !error && <p role="status">프로젝트를 불러오는 중…</p>}
            {items?.map((item) => (
              <Link className="director-row" key={item.id} href={"/projects/" + item.id}>
                <Clapperboard size={20} />
                <div>
                  <strong>{item.name}</strong>
                  <p className="line-clamp-2">{item.prompt}</p>
                </div>
                <small>{item.active_job_id ? "분석 중" : "v" + item.revision}</small>
                <ArrowUpRight size={17} />
              </Link>
            ))}
            {items?.length === 0 && (
              <div className="director-empty">
                <Film size={30} />
                <strong>시리즈의 첫 영상을 만들어 보세요</strong>
                <p>
                  프로젝트를 만든 뒤 레퍼런스 URL로 연출을 배우거나 바로 소재를 넣을 수 있어요. 완성본에서
                  구간을 선택해 남긴 피드백은 다음 편에 활용됩니다.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

function Pick({
  items,
  options,
  change,
  max,
  label,
}: {
  items: Choice[];
  options: Choice[];
  change: (items: Choice[]) => void;
  max: number;
  label: string;
}) {
  return (
    <>
      <NativeSelect
        aria-label={label}
        value=""
        disabled={items.length >= max}
        onChange={(e) => {
          const item = options.find((o) => o.id === e.target.value);
          if (item) change([...items, item]);
        }}
      >
        <option value="">{label}</option>
        {options
          .filter((o) => !items.some((i) => i.id === o.id))
          .map((o) => (
            <option key={o.id} value={o.id}>
              {o.name} · {o.id.slice(-6)}
            </option>
          ))}
      </NativeSelect>
      {items.map((item) => (
        <div className="director-row" key={item.id}>
          <FileVideo size={16} />
          <span className="flex-1">{item.name}</span>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={item.name + " 제거"}
            onClick={() => change(items.filter((i) => i.id !== item.id))}
          >
            <X size={16} />
          </Button>
        </div>
      ))}
    </>
  );
}

function Sources({ studio, onStarted }: { studio: Studio; onStarted: () => void }) {
  const [items, setItems] = useState<Choice[]>([]);
  const [limit, setLimit] = useState(3);
  const [brief, setBrief] = useState("");
  const [url, setUrl] = useState("");
  const [drag, setDrag] = useState(false);
  const { api, act, locked, submit, assets } = studio;
  function add(sources: (File | string)[]) {
    if (locked || !sources.length) return;
    void act(async () => {
      if (items.length + sources.length > 6) throw new Error("한 번에 최대 6개까지 선택할 수 있습니다.");
      for (const source of sources) {
        const item = await api.upload(source);
        setItems((current) => [...current, item]);
        if (typeof source === "string") setUrl("");
      }
      void studio.loadAssets();
    });
  }
  return (
    <fieldset className="director-block" disabled={locked}>
      <h3>
        제작 소재 <small>{items.length} / 6</small>
      </h3>
      <label
        className={"director-drop" + (drag ? " is-over" : "")}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add(Array.from(e.dataTransfer.files));
        }}
      >
        <UploadCloud size={26} />
        <strong>영상 파일을 놓거나 선택하세요</strong>
        <span>파일당 최대 250 MB · 60분</span>
        <input
          className="sr-only"
          type="file"
          multiple
          accept="video/*"
          onChange={(e) => {
            add(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
      </label>
      <div className="flex gap-2">
        <Input
          aria-label="소재 영상 URL"
          type="url"
          placeholder="소재 영상 URL"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <Button variant="secondary" disabled={!url.trim()} onClick={() => add([url])}>
          <Link2 size={14} />
          추가
        </Button>
      </div>
      <Pick items={items} options={assets.clips} change={setItems} max={6} label="영상 라이브러리에서 선택" />
      <label>
        이번 편의 방향 <small>선택 사항</small>
        <Textarea
          rows={2}
          value={brief}
          maxLength={1500}
          onChange={(e) => setBrief(e.target.value)}
          placeholder="예) 두 인터뷰의 관점 차이에 집중해 줘"
        />
      </label>
      <label>
        최대 제작 편수
        <NativeSelect value={limit} onChange={(e) => setLimit(Number(e.target.value))}>
          {[1, 2, 3, 4, 5].map((n) => (
            <option key={n} value={n}>
              최대 {n}편
            </option>
          ))}
        </NativeSelect>
      </label>
      <p>편집 권한이 있는 영상만 넣어 주세요. 이야기의 수에 따라 결과가 더 적거나 없을 수 있습니다.</p>
      <Button
        className="director-primary"
        size="lg"
        disabled={!items.length || !!url.trim()}
        onClick={() =>
          void act(async () => {
            await submit({ kind: "produce", materials: items.map((i) => i.id), brief, limit });
            onStarted();
          })
        }
      >
        <Clapperboard size={17} />
        자동 기획 및 제작
      </Button>
    </fieldset>
  );
}

function References({ studio }: { studio: Studio }) {
  const { value, assets, locked, api, submit, act, loadAssets } = studio;
  const [selected, setSelected] = useState<Choice[]>([]);
  const [url, setUrl] = useState("");
  return (
    <fieldset disabled={locked} className="director-block">
      <h3>레퍼런스 학습</h3>
      <p>
        영상에서 후킹 방식, 전개 순서, 화면과 문구 연출을 분석해 기본 제작 지침을 갱신합니다. 원본은 편집
        소재에서 제외됩니다.
      </p>
      <Input
        aria-label="레퍼런스 URL"
        placeholder="레퍼런스 URL"
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        disabled={selected.length >= 4}
      />
      <Pick
        items={selected}
        options={assets.refs}
        change={setSelected}
        max={url.trim() ? 3 : 4}
        label="저장된 레퍼런스에서 선택"
      />
      <Button
        variant="secondary"
        disabled={!url.trim() && !selected.length}
        onClick={() =>
          void act(async () => {
            const ids = selected.map((i) => i.id);
            if (url.trim()) ids.push(await api.importReference(url));
            await submit({ kind: "learn", references: [...new Set(ids)] });
            setSelected([]);
            setUrl("");
            void loadAssets();
          })
        }
      >
        포맷 학습 시작
      </Button>
      {value.references.map((id) => (
        <small key={id}>{assets.refs.find((x) => x.id === id)?.name ?? id} · 학습 완료</small>
      ))}
    </fieldset>
  );
}

function Memory({ studio, open }: { studio: Studio; open: (id: string) => void }) {
  const { value, api, act, locked } = studio;
  const labels: Record<RuleState, string> = { candidate: "후보", confirmed: "확정", ignored: "제외" };
  return (
    <div className="director-grid">
      <div className="director-stack">
        <References studio={studio} />
        <FormatForm
          key={value.revision}
          initial={value}
          disabled={locked}
          save={(settings) => void act(() => api.save(value, settings))}
        />
      </div>
      <section className="director-block">
        <h3>
          학습한 연출 <small>{value.rules.filter((r) => r.active).length}개 사용 중</small>
        </h3>
        <p>
          완성된 수정본의 규칙은 비슷한 장면에서 후보로 검토합니다. 확정한 규칙을 우선하며 제외한 규칙은 다음
          기획에 보내지 않습니다.
        </p>
        {value.rules.length === 0 && (
          <div className="director-empty">
            <Brain size={28} />
            영상에서 장면을 선택하고 연출을 수정하면 여기에 근거와 적용 조건이 쌓입니다.
          </div>
        )}
        {value.rules
          .slice()
          .reverse()
          .map((r) => (
            <article key={r.id} className="director-memory">
              <div className="director-between">
                <strong>
                  {roleNames[r.role]} · {r.condition}
                </strong>
                <NativeSelect
                  aria-label="규칙 상태"
                  disabled={locked}
                  value={r.state}
                  onChange={(e) => void act(() => api.rule(value, r.id, e.target.value as RuleState))}
                >
                  {Object.entries(labels).map(([key, label]) => (
                    <option key={key} value={key}>
                      {label}
                    </option>
                  ))}
                </NativeSelect>
              </div>
              <div>{r.rule}</div>
              <p>
                “{r.feedback}” · {time(r.start_ms)}–{time(r.end_ms)}
              </p>
              {r.reference && (
                <p>참고 영상 · {studio.assets.refs.find((i) => i.id === r.reference)?.name ?? r.reference}</p>
              )}
              {r.font_id && (
                <p>글꼴 · {studio.assets.fonts.find((i) => i.id === r.font_id)?.name ?? r.font_id}</p>
              )}
              {!!r.replaces.length && <small>확정 시 이전 규칙 {r.replaces.length}개 대체</small>}
              {!r.active && r.state !== "ignored" && (
                <small>완성 전이거나 다른 규칙으로 대체되어 사용하지 않습니다.</small>
              )}
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => open(r.source_run)}>
                  수정 전
                </Button>
                <Button size="sm" variant="secondary" onClick={() => open(r.revised_run)}>
                  수정 후
                </Button>
              </div>
            </article>
          ))}
        <details>
          <summary>다음 기획에 쓰는 포맷 프롬프트</summary>
          <p className="whitespace-pre-wrap">{value.format_prompt}</p>
        </details>
      </section>
    </div>
  );
}

export function ProjectStudio({ id }: { id: string }) {
  const state = useProject(director, id);
  const [tab, setTab] = useState("videos");
  const [selected, select] = useState("");
  const { value, error, refresh, busy } = state;
  if (!value)
    return (
      <div className="view-page director">
        {error ? (
          <p role="alert">
            {error} <Button onClick={() => void refresh()}>다시 시도</Button>
          </p>
        ) : (
          "프로젝트를 불러오는 중…"
        )}
      </div>
    );
  const studio = { ...state, value };
  const current = value.jobs.find((j) => j.id === value.active_job_id);
  return (
    <div className="view-page director">
      <div className="director-inner">
        <Link className="director-back" href="/projects">
          <ArrowLeft size={14} />
          프로젝트 목록
        </Link>
        <PageHeader
          title={value.name}
          description={
            "제작 지침 v" +
            value.revision +
            " · 레퍼런스 " +
            value.references.length +
            "개 · 연출 규칙 " +
            value.rules.filter((r) => r.active).length +
            "개"
          }
          actions={
            <Button
              variant="secondary"
              onClick={() => {
                void state.reload();
                void state.loadAssets();
              }}
            >
              <RefreshCw size={14} />
              새로고침
            </Button>
          }
        />
        <nav className="director-nav">
          <button aria-pressed={tab === "videos"} onClick={() => setTab("videos")}>
            <Film size={17} />
            영상 제작
          </button>
          <button aria-pressed={tab === "brain"} onClick={() => setTab("brain")}>
            <Brain size={17} />
            Brain · 제작 지침
          </button>
        </nav>
        <p className="director-notice">
          학습·기획·수정 시 영상의 샘플 화면과 분석에 필요한 음성을 OpenAI에 전송합니다. 모델 사용료가
          발생합니다.
        </p>
        {(busy || current) && (
          <div role="status" className="director-progress">
            {current?.summary || "요청을 처리하고 있습니다…"}
            {current?.stale && (
              <Button
                variant="secondary"
                onClick={() => void state.act(() => director.release(value, current.id))}
              >
                중단된 기획 해제
              </Button>
            )}
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {tab === "brain" && (
          <Memory
            studio={studio}
            open={(run) => {
              select(run);
              setTab("videos");
            }}
          />
        )}
        <div className={tab === "videos" ? "director-grid" : "hidden"}>
          <Sources studio={studio} onStarted={() => select("")} />
          <Productions studio={studio} selected={selected} select={select} active={tab === "videos"} />
        </div>
        {tab === "brain" && value.jobs[0]?.state === "failed" && <p role="alert">{value.jobs[0].summary}</p>}
      </div>
    </div>
  );
}
