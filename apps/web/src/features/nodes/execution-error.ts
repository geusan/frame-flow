import type { CanvasRunRecord } from "@/lib/api";

const missingCause = "실패 원인이 기록되지 않았습니다. 실행 로그를 확인하세요.";
const httpCauses: Record<string, string> = {
  "401": "인증 실패", "403": "접근 권한 부족", "429": "요청 한도 초과",
};

// Older runs have the view number and the provider's message in a single string.
export function executionError(error?: string, logs?: string[]): string {
  const last = logs?.at(-1)?.trim();
  const message = error?.trim() || (last && /error|fail|오류|실패|interrupted|timeout|timed out|시간 초과/i.test(last) ? last : "");
  if (!message) return missingCause;
  const view = /^(Studio character|Avatar) view (\d+\/\d+) failed:\s*/i.exec(message);
  const stage = view ? `이미지 ${view[2]} · ` : "";
  const reason = message.slice(view?.[0].length ?? 0).trim();
  if (/^Connection error\.?$/i.test(reason)) {
    return stage + (view?.[1].toLowerCase() === "studio character" ? "OpenAI 연결 오류" : "서버 연결 오류");
  }
  if (/^Request timed out\.?$/i.test(reason)) return stage + "요청 시간 초과";

  // Keep provider payloads, signed URLs and credentials out of the canvas preview.
  const status = /^Error code: (\d{3})\b/.exec(reason)?.[1];
  if (status && httpCauses[status]) return `${stage}${httpCauses[status]} (HTTP ${status})`;
  const detail = /["']message["']\s*:\s*["']([^"'\n]+)/.exec(reason)?.[1];
  const summary = (detail ?? reason).split(/\r?\n|\{|\[\s*["']/u, 1)[0]
    .replace(/https?:\/\/\S+|data:\S+|Bearer\s+\S+|\bsk-[\w-]+/gi, "…")
    .replace(/\b(api[_-]?key|token|password|secret)\s*[:=]\s*\S+/gi, "$1=…")
    .trim();
  if (status) return `${stage}${detail && summary ? summary : "서버 요청 실패"} (HTTP ${status})`;
  return stage + (summary || "오류 세부 정보는 실행 로그에서 확인하세요.");
}

export function runFailure(run?: CanvasRunRecord) {
  if (!run || ["SUCCEEDED", "CANCELED", "CANCELLED"].includes(run.status)) return;
  const failed = run.node_runs.filter(node => node.status === "FAILED");
  const node = failed.find(item => item.error?.trim()) ?? failed[0];
  if (!node && run.status !== "FAILED") return;
  const nodeId = node?.canvas_node_id;
  const snapshot = Array.isArray(run.graph?.nodes) && run.graph.nodes.find(item => item?.id === nodeId);
  const label = snapshot?.data?.label;
  return {
    nodeId,
    label: typeof label === "string" && label.trim() ? label : node?.node_key || "워크플로우",
    message: executionError(node?.error, node?.logs),
  };
}
