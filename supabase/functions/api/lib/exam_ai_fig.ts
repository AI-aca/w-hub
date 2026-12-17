// 시험지 AI 분석(항목 150) — [한글 파일로 내려받기] 문항 그림을 어느 문항에 넣을지(검수 Rv267 3차 중간 1·2).
//   번호 글자로만 잇지 않는다: 확정할 때(anaAiConfirm) 원문 그림(figure box) ↔ 저장 문항을 잇고 그 문항 내용의 지문(sha256)을 q_map 에 남긴다.
//   내려받을 때(anaAiFigures)는 지금 문항 중 내용 지문이 그때와 같은 줄 하나에만 그림을 준다 — 번호를 맞바꾸거나 문항을 통째로 바꿔도 다른 문항에 붙지 않는다.
//   확정 때 잇기: 원문 번호(띄어쓰기 무시)가 원문 안에서도 저장 문항 안에서도 하나일 때만. 앞 쪽 마지막 문항과 다음 쪽 첫 문항의 번호가 같으면 한 문항(쪽 넘김).
//   오타 고침(검수 Rv267Dm2): 지문이 맞는 줄이 없을 때, 확정 때의 줄 번호(id — 칸 저장·줄 옮기기는 id 를 지키고 통째 저장은 새로 만든다)가 그대로이고
//   문항 번호도 같으며, 지금 내용이 다른 확정 문항의 지문이 아니고 그 줄을 다른 그림이 쓰지 않으며, 확정 때 내용과 글자 차이가 10%(적어도 2자) 안일 때만 그 줄에 잇는다.
//   이어지지 않은 그림은 넣지 않고 까닭별 개수로 알린다(nolink 번호로 못 이음 · bad 위치가 올바르지 않음 · changed 확정 뒤 내용이 바뀜 · same 같은 내용 문항이 여럿 · pdfno 스캔 PDF 쪽 번호를 믿을 수 없음).
//   스캔 PDF 쪽은 화면이 PDF 의 실제 쪽(pdf_no — 서버가 읽을 때 PDF 쪽 수와 견줘 믿은 번호)을 그려 자른다. 짧은 문항(20자 미만)은 오타 규칙을 쓰지 않는다.
//   v3(항목 150 마무리): q_map 에 원문 문항 id(src)도 남겨, 한글 파일 본문을 원문 blocks(공통 지문·발문·배점·보기·선지·표·그림 자리 그대로, 정답 뺌)로 만든다(docs).
//     v2(그 전에 확정한 분석)는 그림만 준다 — 본문은 화면이 저장된 문항 내용으로.
import type { Tx } from "./db.ts";
import { sha256 } from "./util.ts";
import { type Blk, type Box, boxOf, type TItem, transcriptItems } from "./exam_ai_qs.ts";

export { type Box, boxOf };

/** id·text = 확정 때 줄 번호·내용(그림이 있는 문항만 text — 오타 고침 판정용) */
/** src(v3) = 이 줄에 이은 원문 문항 id(lib/exam_ai_qs.ts — 쪽 열쇠#쪽 안 차례). 한글 파일 본문을 이 원문 blocks 로 만든다(원장님 지시문 5단계 — content 는 분석표 전용) */
export interface QmapQ { seq: number; no: string; fp: string; figs: { page: string; box: Box }[]; id?: number; text?: string; src?: string }
export interface Qmap { v: 2 | 3; qs: QmapQ[]; loose: { nolink: number; bad: number } }
/** 한글 파일 본문 블록(정답 없음). 그림은 figs 의 차례 번호(f)와 그림 선지 기호(label) */
export type DocBlock = { type: "text"; text: string } | { type: "box"; title: string; lines: string[] } | { type: "table"; rows: string[][] }
  | { type: "choices"; labels: string[]; items: string[] } | { type: "figure"; f: number; label: string };
export interface QDoc { row_id: number; points: string; pre: { applies_to: string; blocks: DocBlock[] }[]; blocks: DocBlock[] }
/** pdfno = 스캔 PDF 쪽인데 실제 쪽 번호를 믿을 수 없음(AI 가 번호를 안 적음·겹침·범위 밖 — exam_ai_pdf.ts) */
export type Lost = { nolink: number; bad: number; changed: number; same: number; pdfno: number };

const numKey = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
const norm = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();
/** 문항 내용 지문(띄어쓰기 차이는 같게). 내용이 비면 "" — 잇지 않는다 */
export const contentFp = async (v: unknown): Promise<string> => {
  const t = norm(v);
  return t ? (await sha256(t)).slice(0, 32) : "";
};
/** 짧은 문항(정리한 글자 수 TYPO_MIN 미만)은 글자 두어 개로 다른 문항이 될 수 있어 오타 규칙을 쓰지 않는다(검수 Rv273 낮음) */
export const TYPO_MIN = 20;
/** 오타 고침 정도인가: 둘 다 TYPO_MIN 자 이상이고 글자 고침 거리(Levenshtein) ≤ max(2, 긴 쪽 길이의 10%). 넘는 순간 그만 셈 */
export function nearText(a0: unknown, b0: unknown): boolean {
  const a = norm(a0), b = norm(b0), k = Math.max(2, Math.floor(Math.max(a.length, b.length) * 0.1));
  if (a.length < TYPO_MIN || b.length < TYPO_MIN || Math.abs(a.length - b.length) > k) return false;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (Math.min(...cur) > k) return false;
    prev = cur;
  }
  return prev[b.length] <= k;
}


type ItemFig = { page: string; box: Box };
/** 원문 문항 하나의 그림(자기 블록 + 붙은 공통 자료, 위치가 올바른 것만) · 위치가 틀린 그림 수 */
function itemFigs(q: ReturnType<typeof transcriptItems>[number]): { figs: ItemFig[]; bad: number } {
  const figs: ItemFig[] = [];
  let bad = 0;
  for (const b of [...q.shared.flatMap((s) => s.blocks), ...q.blocks]) {
    if (b.type !== "figure") continue;
    const box = boxOf(b.box);
    if (box) figs.push({ page: b.page, box }); else bad++;
  }
  return { figs, bad };
}
const runPages = (tx: Tx, runId: number) => tx`select page_key, coalesce(transcript_edit, transcript) as t from exam_analysis.ai_pages where run_id = ${runId} order by seq`;

/** 확정할 때: 저장된 문항(차례대로)과 원문 문항(lib/exam_ai_qs.ts transcriptItems — 이어진 문항 합침 · 공통 자료 붙임)을 이어 q_map(v3)을 만든다.
 *  번호(띄어쓰기 무시)가 원문 안에서도 저장 문항 안에서도 하나일 때만 잇는다 */
export async function buildQmap(tx: Tx, runId: number, paperId: number): Promise<Qmap> {
  const rows = await tx`select id::int as id, seq, no, content from exam_analysis.paper_questions where paper_id = ${paperId} order by seq`;
  const items = transcriptItems((await runPages(tx, runId)) as unknown as { page_key: string; t: unknown }[]);
  const tCount = new Map<string, number>(), sCount = new Map<string, number>();
  for (const q of items) { const k = numKey(q.number); if (k) tCount.set(k, (tCount.get(k) ?? 0) + 1); }
  for (const r of rows) { const k = numKey(r.no); if (k) sCount.set(k, (sCount.get(k) ?? 0) + 1); }
  const qs: QmapQ[] = [];
  for (const r of rows) qs.push({ seq: r.seq as number, no: r.no as string, fp: await contentFp(r.content), figs: [], id: r.id as number, text: norm(r.content) });
  const loose = { nolink: 0, bad: 0 };
  for (const t of items) {
    const { figs, bad } = itemFigs(t), key = numKey(t.number);
    loose.bad += bad;
    const at = key && tCount.get(key) === 1 && sCount.get(key) === 1 ? qs.find((q) => numKey(q.no) === key) : undefined;
    if (at) { at.src = t.id; at.figs.push(...figs); } else loose.nolink += figs.length;
  }
  for (const q of qs) if (!q.figs.length && !q.src) delete q.text; // 내용은 이은 문항만 남김(오타 고침 판정용)
  return { v: 3, qs, loose };
}

const s = (v: unknown, n: number) => (typeof v === "string" ? v : v == null ? "" : String(v)).slice(0, n);
const strs = (v: unknown, n: number, m: number) => (Array.isArray(v) ? v.slice(0, m).map((x) => s(x, n)) : []);
/** 원문 블록 → 한글 파일 블록(정답·모르는 종류는 뺌). 그림은 fig(page, box) 를 불러 차례 번호를 받는다(위치가 틀리면 뺌) */
function docBlocks(bs: (Blk & { page: string })[], fig: (f: ItemFig) => number): DocBlock[] {
  const out: DocBlock[] = [];
  for (const b of bs) {
    if (b.type === "text") out.push({ type: "text", text: s(b.text, 20000) });
    else if (b.type === "box") out.push({ type: "box", title: s(b.title, 100), lines: strs(b.lines, 4000, 100) });
    else if (b.type === "table") out.push({ type: "table", rows: (Array.isArray(b.rows) ? b.rows : []).slice(0, 60).map((r) => strs(r, 2000, 30)) });
    else if (b.type === "choices") out.push({ type: "choices", labels: strs(b.labels, 20, 20), items: strs(b.items, 4000, 20) });
    else if (b.type === "figure") { const box = boxOf(b.box); if (box) out.push({ type: "figure", f: fig({ page: b.page, box }), label: s(b.choice_label, 20) }); }
  }
  return out;
}

/** 내려받을 때: 확정 q_map + 지금 문항 → 줄 번호(id)마다 그림 · (v3) 원문 본문(docs). 쪽 그림이 없는 쪽(스캔 PDF)은 pdf_no 에 쪽 번호(주소는 PDF 원본).
 *  잇기는 내용 지문(그대로인 줄 하나) → 오타 고침 규칙. 잇지 못한 줄은 본문(docs)도 주지 않는다(화면이 저장된 문항 내용으로 만듦) */
export async function figuresNow(tx: Tx, runId: number, qm: Qmap, paperId: number, isPdf: (path: string) => boolean) {
  const rows = await tx`select id::int as id, no, content from exam_analysis.paper_questions where paper_id = ${paperId} order by seq`;
  const byFp = new Map<string, number[]>(), byId = new Map<number, { no: string; content: string; fp: string }>();
  for (const r of rows) {
    const f = await contentFp(r.content);
    if (f) byFp.set(f, [...(byFp.get(f) ?? []), r.id as number]);
    byId.set(r.id as number, { no: r.no as string, content: r.content as string, fp: f });
  }
  const mapFp = new Map<string, number>();
  for (const q of qm.qs) if (q.fp) mapFp.set(q.fp, (mapFp.get(q.fp) ?? 0) + 1);
  const lost: Lost = { nolink: qm.loose.nolink, bad: qm.loose.bad, changed: 0, same: 0, pdfno: 0 };
  let total = qm.loose.nolink + qm.loose.bad;
  const linked: { q: QmapQ; row: number; at: number }[] = [], taken = new Set<number>(), typo: { q: QmapQ; at: number }[] = [];
  for (const [at, q] of qm.qs.entries()) {
    if (!q.figs.length && !q.src) continue;
    total += q.figs.length;
    const ids = q.fp ? byFp.get(q.fp) ?? [] : [];
    if (!ids.length) typo.push({ q, at });
    else if (ids.length > 1 || (mapFp.get(q.fp) ?? 0) > 1) lost.same += q.figs.length;
    else { taken.add(ids[0]); linked.push({ q, row: ids[0], at }); }
  }
  // 오타 고침: 같은 줄 번호·같은 문항 번호·다른 확정 문항 내용 아님·그 줄을 다른 문항이 안 씀·글자 차이 작음 — 모두 맞을 때만
  for (const { q, at } of typo) {
    const r = q.id ? byId.get(q.id) : undefined;
    const ok = r && q.text && numKey(r.no) === numKey(q.no) && !mapFp.has(r.fp) && !taken.has(q.id!) && nearText(q.text, r.content);
    if (ok) { taken.add(q.id!); linked.push({ q, row: q.id!, at }); } else lost.changed += q.figs.length;
  }
  linked.sort((a, b) => a.at - b.at); // 확정 문항 차례(쪽 차례) 그대로
  // v3: 원문 문항(id)으로 본문 만들기. 그림은 본문 안 자리 그대로(want 의 차례 번호 — 아래에서 걸러진 뒤 번호로 다시 맞춤)
  const items: Map<string, TItem> = qm.v === 3 && linked.some((x) => x.q.src) ? new Map(transcriptItems((await runPages(tx, runId)) as unknown as { page_key: string; t: unknown }[]).map((t) => [t.id, t] as const)) : new Map();
  const want: { row_id: number; page: string; box: Box }[] = [], docs: QDoc[] = [];
  for (const { q, row } of linked) {
    const it = q.src ? items.get(q.src) : undefined;
    if (!it) { for (const f of q.figs) want.push({ row_id: row, ...f }); continue; } // v2 또는 원문 문항이 없어짐: 그림만(본문은 화면이 저장 내용으로)
    const fig = (f: ItemFig) => { want.push({ row_id: row, ...f }); return want.length - 1; };
    const pre = it.shared.map((x) => ({ applies_to: x.applies_to, blocks: docBlocks(x.blocks, fig) }));
    docs.push({ row_id: row, points: it.points, pre, blocks: docBlocks(it.blocks, fig) });
  }
  const keys = [...new Set(want.map((f) => f.page))];
  const ps = keys.length ? await tx`select page_key, coalesce(nullif(fixed_path, ''), image_path) as path, transcript->'pdf_page' as pdf_page
    from exam_analysis.ai_pages where run_id = ${runId} and page_key = any(${keys})` : [];
  const path = new Map(ps.map((p) => [p.page_key as string, p.path as string]));
  // 스캔 PDF 바로 분석의 쪽: 서버가 PDF 쪽 수와 견줘 믿은 실제 쪽 번호(원문 pdf_page — AI 원본 칸, 사람이 고친 원문이 아님). 없으면 그 쪽 그림은 넣지 않음
  const pdfPage = new Map(ps.filter((p) => isPdf(p.path as string)).map((p) => [p.page_key as string, typeof p.pdf_page === "number" && Number.isInteger(p.pdf_page) && p.pdf_page > 0 ? p.pdf_page : 0]));
  const keep: number[] = [];
  want.forEach((f, i) => {
    if (!path.has(f.page)) lost.changed++; // 쪽 줄이 없어짐(다시 읽기 등)
    else if (pdfPage.get(f.page) === 0) lost.pdfno++;
    else keep.push(i);
  });
  const newNo = new Map(keep.map((i, k) => [i, k]));
  const figs = keep.map((i) => want[i]);
  const fix = (bs: DocBlock[]): DocBlock[] => bs.flatMap((b): DocBlock[] => (b.type !== "figure" ? [b] : newNo.has(b.f) ? [{ ...b, f: newNo.get(b.f)! }] : []));
  for (const d of docs) { d.blocks = fix(d.blocks); d.pre = d.pre.map((x) => ({ ...x, blocks: fix(x.blocks) })); }
  const used = [...new Set(figs.map((f) => f.page))];
  const pages = Object.fromEntries(used.map((k) => [k, path.get(k)!]));
  // 스캔 PDF 쪽(쪽 그림 없음): 화면이 PDF 원본의 그 실제 쪽을 pdf.js 로 그려 자른다(쪽 열쇠의 숫자는 쓰지 않음)
  const pdfNo = Object.fromEntries(used.filter((k) => pdfPage.has(k)).map((k) => [k, pdfPage.get(k)!]));
  return { total, figs, pages, pdf_no: pdfNo, lost, docs };
}
