// 시험지 AI 분석(항목 150) — 한글 변환 전용(mode hwpx, 원장님 프롬프트 15줄 1·2·5단계): 확정한 시험 없이 분석의 원문에서 바로 한글 파일 본문을 만든다.
//   문항 = 원문 문항(lib/exam_ai_qs.ts transcriptItems — 이어진 문항 합침·공통 자료 붙임·정답 뺌), 차례대로 row_id 1, 2, …(저장된 문항 줄이 없으므로).
//   본문 블록·그림 자리는 확정 뒤 내려받기(lib/exam_ai_fig.ts figuresNow)와 같은 docBlocks. 그림 주소·PDF 쪽 번호도 같은 모양으로 돌려준다(화면 ai_hwpx.ts 가 같이 자름).
//   선생님이 원문을 고친 것(transcript_edit)이 있으면 그것으로. 분석(③)은 쓰지 않는다 — 단원·난이도 표시는 없다.
import type { Tx } from "./db.ts";
import { type Box, docBlocks, type ItemFig, transcriptItems, transcriptLoose } from "./exam_ai_qs.ts";
import type { DocBlock, QDoc } from "./hwpx/source.ts";

export async function runDocs(tx: Tx, runId: number, isPdf: (path: string) => boolean) {
  const tp = (await tx`select page_key, coalesce(transcript_edit, transcript) as t from exam_analysis.ai_pages where run_id = ${runId} and status = 'read' order by seq`) as unknown as
    { page_key: string; t: unknown }[];
  const items = transcriptItems(tp);
  const notes: string[] = transcriptLoose(tp).map((x) => `${x.number}: ${x.reason}`);
  const want: { row_id: number; page: string; box: Box }[] = [], docs: QDoc[] = [], numbers: { row_id: number; no: string }[] = [];
  items.forEach((it, i) => {
    const row = i + 1, why = new Set<string>(), note = (w: string) => why.add(w);
    const fig = (f: ItemFig) => { want.push({ row_id: row, ...f }); return want.length - 1; };
    const pre = it.shared.map((x) => ({ applies_to: x.applies_to, blocks: docBlocks(x.blocks, fig, note) }));
    docs.push({ row_id: row, points: it.points, pre, blocks: docBlocks(it.blocks, fig, note) });
    numbers.push({ row_id: row, no: it.number });
    if (why.size) notes.push(`${it.number || "번호 없음"}번: ${[...why].join(" · ")}`);
  });
  const keys = [...new Set(want.map((f) => f.page))];
  const ps = keys.length ? await tx`select page_key, coalesce(nullif(fixed_path, ''), image_path) as path, transcript->'pdf_page' as pdf_page
    from exam_analysis.ai_pages where run_id = ${runId} and page_key = any(${keys})` : [];
  const path = new Map(ps.map((p) => [p.page_key as string, p.path as string]));
  // 스캔 PDF 바로 분석(옛 길)의 쪽: 믿은 실제 쪽 번호가 없으면 그 그림은 뺀다(figuresNow 와 같음)
  const pdfPage = new Map(ps.filter((p) => isPdf(p.path as string)).map((p) => [p.page_key as string, typeof p.pdf_page === "number" && Number.isInteger(p.pdf_page) && p.pdf_page > 0 ? p.pdf_page : 0]));
  const lost = { nolink: 0, bad: 0, changed: 0, same: 0, pdfno: 0 }, keep: number[] = [];
  want.forEach((f, i) => { if (!path.has(f.page)) lost.changed++; else if (pdfPage.get(f.page) === 0) lost.pdfno++; else keep.push(i); });
  const newNo = new Map(keep.map((i, k) => [i, k]));
  const fix = (bs: DocBlock[]): DocBlock[] => bs.flatMap((b): DocBlock[] => (b.type !== "figure" ? [b] : newNo.has(b.f) ? [{ ...b, f: newNo.get(b.f)! }] : []));
  for (const d of docs) { d.blocks = fix(d.blocks); d.pre = d.pre.map((x) => ({ ...x, blocks: fix(x.blocks) })); }
  const figs = keep.map((i) => want[i]), used = [...new Set(figs.map((f) => f.page))];
  return {
    run: true, total: want.length, figs, lost, docs, numbers, src_notes: notes.slice(0, 30),
    pages: Object.fromEntries(used.map((k) => [k, path.get(k)!])),
    pdf_no: Object.fromEntries(used.filter((k) => pdfPage.has(k)).map((k) => [k, pdfPage.get(k)!])),
  };
}
