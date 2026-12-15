import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { LIBRARY_PAGE_SIZE } from "@/lib/use-library-page";

export function LibraryPagination({ page, total, loading, onPageChange }: { page: number; total?: number; loading: boolean; onPageChange: (page: number) => void }) {
  const pages = Math.max(1, Math.ceil((total ?? 0) / LIBRARY_PAGE_SIZE));
  return <nav aria-label="목록 페이지" className="mt-5 flex flex-wrap items-center justify-between gap-3">
    <span className="text-sm text-muted-foreground" aria-live="polite">{loading ? "불러오는 중…" : `${(total ?? 0).toLocaleString()}개 · ${page + 1} / ${pages} 페이지`}</span>
    <div className="flex gap-2">
      <Button variant="secondary" disabled={loading || page === 0} onClick={() => onPageChange(page - 1)}><ChevronLeft size={14} /> 이전</Button>
      <Button variant="secondary" disabled={loading || total === undefined || page + 1 >= pages} onClick={() => onPageChange(page + 1)}>다음 <ChevronRight size={14} /></Button>
    </div>
  </nav>;
}
