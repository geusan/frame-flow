"use client";

import { useEffect, useMemo, useState } from "react";
import { Boxes, CircleDollarSign, ShieldCheck, Zap, RefreshCw, Plus } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { SearchField } from "@/components/shared/search-field";
import { NativeSelect } from "@/components/ui/native-select";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { frameflowApi, type ModelRecord } from "@/lib/api";

export function ModelRegistry() {
  const [models, setModels] = useState<ModelRecord[]>([]);
  const [query, setQuery] = useState("");
  const [modality, setModality] = useState("all");
  const [status, setStatus] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [newModel, setNewModel] = useState({ logical_alias: "", exact_model_id: "", provider_key: "openai", modality: "text" });
  useEffect(() => {
    let active = true;
    frameflowApi.listModels()
      .then((rows) => { if (active) setModels(rows); })
      .catch((loadError) => { if (active) setError(loadError instanceof Error ? loadError.message : "Model loading failed"); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  const updateCatalog = async (operation: () => Promise<string>) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const message = await operation();
      setModels(await frameflowApi.listModels());
      setNotice(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Model update failed");
    } finally {
      setBusy(false);
    }
  };
  const activeCount = models.filter((model) => model.status === "active").length;
  const totalUsage = models.reduce((total, model) => total + model.usage_count, 0);
  const totalCost = models.reduce((total, model) => total + model.recorded_cost_usd, 0);
  const visibleModels = useMemo(() => models.filter((model) =>
    `${model.logical_alias} ${model.exact_model_id}`.toLowerCase().includes(query.trim().toLowerCase())
    && (modality === "all" || model.modality === modality)
    && (status === "all" || model.status === status)), [models, modality, query, status]);
  return (
    <div className="view-page models-page">
      <PageHeader title="Model Registry" description="노드는 논리적 별칭만 사용하며, 실제 Provider 모델과 수명주기는 여기서 관리합니다." />
      <Card className="registry-callout"><span className="callout-icon"><ShieldCheck size={18} /></span><div><strong>Model catalog</strong><p>비활성 모델은 새로 선택하거나 실행할 수 없습니다. 저장된 모델을 변경하려면 캔버스에서 다른 모델을 선택하세요.</p></div></Card>
      <div className="mb-3 flex gap-2">
        <Button disabled={busy} onClick={() => void updateCatalog(async () => {
          const result = await frameflowApi.syncOpenAIModels();
          return `${result.discovered}개 조회 · ${result.added.length}개 추가 · 지원 범위 밖 ${result.skipped.length}개 제외`;
        })}><RefreshCw size={14} className={busy ? "spin" : ""} /> OpenAI 모델 동기화</Button>
        <Button variant="outline" disabled={busy} onClick={() => setShowAdd((value) => !value)}><Plus size={14} /> 모델 직접 추가</Button>
      </div>
      {showAdd && <form className="mb-4 flex flex-wrap items-end gap-2" onSubmit={(event) => {
        event.preventDefault();
        void updateCatalog(async () => {
          await frameflowApi.registerModel(newModel);
          setShowAdd(false);
          return `${newModel.logical_alias} 모델을 추가했습니다.`;
        });
      }}>
        <label className="field-label"><span>Provider</span><NativeSelect value={newModel.provider_key} onChange={(event) => setNewModel({ ...newModel, provider_key: event.target.value, modality: models.find((model) => model.provider_key === event.target.value)?.modality ?? "text" })}>{[...new Set(models.map((model) => model.provider_key))].map((provider) => <option key={provider} value={provider}>{provider}</option>)}</NativeSelect></label>
        <label className="field-label"><span>Capability</span><NativeSelect value={newModel.modality} onChange={(event) => setNewModel({ ...newModel, modality: event.target.value })}>{[...new Set(models.filter((model) => model.provider_key === newModel.provider_key).map((model) => model.modality))].map((kind) => <option key={kind} value={kind}>{kind}</option>)}</NativeSelect></label>
        <label className="field-label"><span>Logical alias</span><input required maxLength={128} value={newModel.logical_alias} onChange={(event) => setNewModel({ ...newModel, logical_alias: event.target.value })} placeholder={`${newModel.provider_key}.${["chatgpt", "claude"].includes(newModel.provider_key) ? "local" : newModel.modality}.my-model`} /></label>
        <label className="field-label"><span>Exact model ID</span><input required maxLength={255} value={newModel.exact_model_id} onChange={(event) => setNewModel({ ...newModel, exact_model_id: event.target.value })} placeholder="Provider model ID" /></label>
        <Button disabled={busy} type="submit">추가</Button>
      </form>}
      {notice && <p role="status" className="mb-3 text-sm">{notice}</p>}
      <div className="mb-3.5 flex flex-wrap items-center gap-2">
        <SearchField className="min-w-[250px] max-w-[380px] flex-1" value={query} onChange={event => setQuery(event.target.value)} placeholder="Search alias or model ID…" />
        <NativeSelect aria-label="모델 유형" value={modality} onChange={event => setModality(event.target.value)}>
          <option value="all">All modalities</option>
          {[...new Set(models.map(model => model.modality))].map(kind => <option key={kind} value={kind}>{kind.toUpperCase()}</option>)}
        </NativeSelect>
        <NativeSelect aria-label="모델 상태" value={status} onChange={event => setStatus(event.target.value)}>
          <option value="all">전체 상태</option><option value="active">Active</option><option value="disabled">Disabled</option>
        </NativeSelect>
      </div>
      {error && <p className="experiment-history-state error">{error}</p>}
      {!error && loading && <p className="experiment-history-state">Loading configured model registry…</p>}
      <Card className="data-table-panel model-table-panel">
        <table className="data-table model-table">
          <thead><tr><th>Model / Alias</th><th>Status</th><th>Manage</th><th>Provider / Region</th><th>Configuration</th><th>Modality</th><th>Runs</th><th>Cost</th><th>Last used</th></tr></thead>
          <tbody>{visibleModels.map((model) => <tr key={model.logical_alias}>
            <td><span className="model-alias"><span><Boxes size={13} /></span><span><strong>{model.exact_model_id}</strong><small>{model.logical_alias}</small></span></span></td>
            <td><span className={`registry-status ${model.status}`}><i />{model.status}</span></td>
            <td><Button size="sm" variant="outline" disabled={busy || !!model.unavailable_reason} onClick={() => void updateCatalog(async () => {
              await frameflowApi.setModelEnabled(model.logical_alias, !model.enabled);
              return `${model.logical_alias} · ${model.enabled ? "비활성화" : "활성화"}`;
            })}>{model.unavailable_reason ? "사용 불가" : model.enabled ? "비활성화" : "활성화"}</Button></td>
            <td>{model.provider}<small>{model.region}</small></td>
            <td><small>{model.unavailable_reason || model.configuration}</small></td>
            <td><Badge>{model.modality}</Badge></td>
            <td>{model.usage_count}</td>
            <td>${model.recorded_cost_usd.toFixed(2)}</td>
            <td>{model.last_used_at ? new Date(model.last_used_at).toLocaleString("ko-KR") : "Never"}</td>
          </tr>)}</tbody>
        </table>
        {!loading && !error && !visibleModels.length && <p className="p-4 text-sm">조건에 맞는 모델이 없습니다.</p>}
      </Card>
      <div className="registry-footer-grid"><Card><span><Zap size={15} /></span><div><strong>사용 가능한 모델</strong><p>전체 {models.length}개 중 {activeCount}개 활성화</p></div></Card><Card><span><CircleDollarSign size={15} /></span><div><strong>Recorded usage</strong><p>{totalUsage} experiments · ${totalCost.toFixed(2)} stored cost</p></div></Card></div>
    </div>
  );
}
