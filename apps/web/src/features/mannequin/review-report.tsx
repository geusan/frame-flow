import type { CanvasRunRecord } from "@/lib/api";

// Keep model output as plain React text. Format the requested evidence rows
// when present and preserve unstructured responses for download.
export function ReviewReport({ text, run, target }: { text: string; run: CanvasRunRecord; target: string }) {
  const nodes = run.graph?.nodes as Array<{ id: string; data?: { config?: { instructions?: string } } }> | undefined;
  const used = nodes?.find(n => n.id === target)?.data?.config?.instructions;
  return <div className="pose-report">
    <strong>검수 보고서</strong>
    <div className="pose-report-body" tabIndex={0} aria-label="검수 보고서 본문">
      {text.split(/\r?\n/).map((raw, i) => {
        const line = raw.trim().replaceAll("**", "");
        if (!line || /^[|\s:-]+$/.test(line)) return null;
        if (/^#+\s/.test(line)) return <h4 key={i}>{line.replace(/^#+\s*/, "")}</h4>;
        const cells = line.replace(/^\||\|$/g, "").split("|").map(cell => cell.trim());
        if (cells.length === 3) {
          const [title, evidence, verdict] = cells;
          if (verdict === "판정" && title === "항목") return null;
          return <section key={i}>
            <header>{title}<span data-verdict={verdict}>{verdict}</span></header>
            <p>{evidence}</p>
          </section>;
        }
        return <p key={i}>{line}</p>;
      })}
    </div>
    {used && <details className="pose-review-details"><summary>이 검수에 사용한 프롬프트</summary><p>{used}</p></details>}
    <a download="pose-review.txt" href={"data:text/plain;charset=utf-8," + encodeURIComponent(text)}>보고서 저장</a>
  </div>;
}
