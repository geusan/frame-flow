"use client";

import { useEffect, useState } from "react";
import { Database, Save } from "lucide-react";
import { PageHeader } from "@/components/shared/page-header";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { frameflowApi, type StorageConfiguration, type StorageProfile } from "@/lib/api";

const names: Record<string,string> = { minio: "MinIO / 로컬", r2: "Cloudflare R2", s3: "AWS S3" };
const defaults = (provider = "minio"): Record<string,string> => ({
  provider, name: names[provider], region: provider === "r2" ? "auto" : "us-east-1",
  endpoint_url: provider === "minio" ? "http://minio:9000" : "",
  public_endpoint_url: provider === "minio" ? "http://localhost:9000" : "",
  account_id: "", access_key: "", secret_key: "", session_token: "", auth_mode: "access_key",
  reference_bucket: "project-reference-private", formats_bucket: "project-derived-formats",
  generation_bucket: "project-generation-assets", renders_bucket: "project-final-renders",
  addressing_style: provider === "s3" ? "auto" : "path", signed_url_ttl_seconds: "900",
});

export function StorageSettingsView() {
  const [state,setState]=useState<StorageConfiguration|null>(null);
  const [selected,setSelected]=useState("");
  const [draft,setDraft]=useState(defaults());
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const profile=state?.profiles.find(p=>p.id===selected);
  const active=state?.profiles.find(p=>p.id===state.active_profile_id);
  const baseline=defaults(profile?.provider);
  if(profile) Object.keys(baseline).forEach(k=>{if(k in profile && !["access_key","secret_key","session_token"].includes(k)) baseline[k]=String(profile[k as keyof StorageProfile]??"");});
  const unsaved=Boolean(selected) && Object.keys(draft).some(k=>draft[k]!==baseline[k]);
  function choose(p?: StorageProfile) {
    setSelected(p?.id??""); setError(""); setMessage("");
    const next=defaults(p?.provider);
    if(p) Object.keys(next).forEach(k=>{if(k in p && !["access_key","secret_key","session_token"].includes(k)) next[k]=String(p[k as keyof StorageProfile]??"");});
    setDraft(next);
  }
  useEffect(()=>{frameflowApi.storageSettings().then(data=>{setState(data);choose(data.profiles.find(p=>p.id===data.active_profile_id));}).catch(e=>setError(String(e)));},[]);
  async function run(action:()=>Promise<void>) {
    setBusy(true);setError("");setMessage("");
    try { await action(); } catch(e) { setError(e instanceof Error?e.message:String(e)); } finally { setBusy(false); }
  }
  const change=(key:string,value:string)=>setDraft(d=>({...d,[key]:value}));
  function field(key:string,label:string,secret=false,placeholder="") {
    return <Label className="grid gap-2" key={key} htmlFor={`storage-${key}`}><span>{label}</span><Input id={`storage-${key}`} type={secret?"password":"text"} autoComplete="off" value={draft[key]??""} disabled={busy} placeholder={placeholder || (secret && profile ? "저장된 값 유지 · 변경할 때만 입력" : "")} onChange={e=>change(key,e.target.value)} /></Label>;
  }
  return <div className="view-page settings-page">
    <PageHeader title="File storage" description="파일 저장소와 인증 정보를 이곳에서 관리합니다. 새 파일은 선택한 저장소에 저장하고, 기존 파일은 원래 연결로 계속 엽니다." />
    <Card className="p-5 mb-4"><p className="flex gap-2 items-center"><Database size={18}/>현재 저장소: <strong>{active ? `${active.name} · ${names[active.provider]}` : `환경변수 · ${names[state?.environment_provider??""]??state?.environment_provider??"불러오는 중"}`}</strong></p></Card>
    <Card className="p-5 grid gap-5">
      <Label className="grid gap-2" htmlFor="storage-connection"><span>저장된 연결</span><NativeSelect id="storage-connection" disabled={busy} value={selected} onChange={e=>choose(state?.profiles.find(p=>p.id===e.target.value))}><option value="">새 연결 만들기</option>{state?.profiles.map(p=><option key={p.id} value={p.id}>{p.name} · {names[p.provider]}{p.id===state.active_profile_id?" · 사용 중":""}</option>)}</NativeSelect></Label>
      <div className="grid gap-4 md:grid-cols-2">
        <Label className="grid gap-2" htmlFor="storage-provider"><span>Storage provider</span><NativeSelect id="storage-provider" disabled={busy || Boolean(selected)} value={draft.provider} onChange={e=>setDraft(defaults(e.target.value))}>{Object.entries(names).map(([key,name])=><option key={key} value={key}>{name}</option>)}</NativeSelect></Label>
        {field("name","연결 이름")}
        {draft.provider==="r2" && field("account_id","Cloudflare Account ID")}
        {field("region","Region")}
        {field("endpoint_url",draft.provider==="s3"?"S3 endpoint (AWS 기본 주소는 비워 두세요)":draft.provider==="r2"?"S3 endpoint (R2 기본 주소는 Account ID로 생성)":"MinIO 서버 endpoint")}
        {field("public_endpoint_url","브라우저용 endpoint (같으면 비워 두세요)")}
        {draft.provider==="s3" && <Label className="grid gap-2" htmlFor="storage-auth"><span>인증 방식</span><NativeSelect id="storage-auth" disabled={busy} value={draft.auth_mode} onChange={e=>change("auth_mode",e.target.value)}><option value="access_key">Access key</option><option value="iam_role">실행 서버의 IAM role / AWS credential chain</option></NativeSelect></Label>}
        {draft.auth_mode==="access_key" && <>{field("access_key","Access Key ID",true)}{field("secret_key","Secret Access Key",true)}{draft.provider==="s3" && field("session_token","Session token (임시 자격증명 사용 시)",true)}</>}
      </div>
      <p>미리 생성한 비공개 버킷을 지정하세요. 분석 원본은 생성 파일과 별도 버킷으로 보관합니다.</p>
      <div className="grid gap-4 md:grid-cols-2">{field("reference_bucket","분석 원본 버킷")}{field("formats_bucket","포맷·대본 버킷")}{field("generation_bucket","생성 에셋 버킷")}{field("renders_bucket","완성 영상 버킷")}{field("signed_url_ttl_seconds","서명 URL 유효 시간 (초)")}</div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={()=>void run(async()=>{const saved=await frameflowApi.saveStorage({...draft,signed_url_ttl_seconds:Number(draft.signed_url_ttl_seconds)},selected||undefined);setState(await frameflowApi.storageSettings());choose(saved);setMessage("연결을 저장했습니다. 연결 확인 후 기본 저장소로 선택하세요.");})}><Save size={14}/>연결 저장</Button>
        <Button variant="secondary" disabled={busy||!selected||unsaved} onClick={()=>void run(async()=>{await frameflowApi.testStorage(selected);setMessage("모든 버킷의 업로드·다운로드 검증이 완료됐습니다.");})}>연결 확인</Button>
        <Button variant="secondary" disabled={busy||!selected||unsaved||selected===state?.active_profile_id} onClick={()=>void run(async()=>{setState(await frameflowApi.activateStorage(selected));setMessage("새 파일의 기본 저장소를 변경했습니다. 기존 파일은 계속 원래 위치에서 읽습니다.");})}>이 저장소 사용</Button>
        {selected && draft.auth_mode==="access_key" && <Button variant="secondary" disabled={busy||!draft.access_key||!draft.secret_key} onClick={()=>void run(async()=>{const p=await frameflowApi.rotateStorageCredentials(selected,{access_key:draft.access_key,secret_key:draft.secret_key,session_token:draft.session_token||""});choose(p);setState(await frameflowApi.storageSettings());setMessage("기존 연결의 자격증명을 갱신했습니다.");})}>자격증명 갱신</Button>}
      </div>
      {unsaved && <p>변경한 연결 정보를 먼저 저장하세요.</p>}
      <small>버킷·주소를 변경해 저장하면 새 연결로 보존됩니다. 키만 교체할 때는 ‘자격증명 갱신’을 사용하세요.</small>
    </Card>
    {error && <p role="alert" className="provider-save-message error">{error}</p>}
    {message && <p role="status" className="provider-save-message success">{message}</p>}
    {busy && <p role="status">처리 중입니다.</p>}
  </div>;
}
