// 시험지 AI 분석(항목 150) — [한글 파일로 내려받기] 문항 그림을 어느 문항에 넣을지(검수 Rv267 3차 중간 1·2).
//   번호 글자로만 잇지 않는다: 확정할 때(anaAiConfirm) 원문 그림(figure box) ↔ 저장 문항을 잇고 그 문항 내용의 지문(sha256)을 q_map 에 남긴다.
//   내려받을 때(anaAiFigures)는 지금 문항 중 내용 지문이 그때와 같은 줄 하나에만 그림을 준다 — 번호를 맞바꾸거나 문항을 통째로 바꿔도 다른 문항에 붙지 않는다.
//   확정 때 잇기: 원문 번호(띄어쓰기 무시)가 원문 안에서도 저장 문항 안에서도 하나일 때만. 앞 쪽 마지막 문항과 다음 쪽 첫 문항의 번호가 같으면 한 문항(쪽 넘김).
//   이어지지 않은 그림은 넣지 않고 까닭별 개수로 알린다(nolink 번호로 못 이음 · bad 위치가 올바르지 않음 · changed 확정 뒤 내용이 바뀜 · same 같은 내용 문항이 여럿 · pdf 스캔 PDF 쪽).
import type { Tx } from "./db.ts";
import { sha256 } from "./util.ts";

export type Box = [number, number, number, number];
export interface QmapQ { seq: number; no: string; fp: string; figs: { page: string; box: Box }[] }
export interface Qmap { v: 2; qs: QmapQ[]; loose: { nolink: number; bad: number } }
export type Lost = { nolink: number; bad: number; changed: number; same: number; pdf: number };

const numKey = (v: unknown) => String(v ?? "").replace(/\s+/g, "");
/** 문항 내용 지문(띄어쓰기 차이는 같게). 내용이 비면 "" — 잇지 않는다 */
export const contentFp = async (v: unknown): Promise<string> => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  return t ? (await sha256(t)).slice(0, 32) : "";
};
/** 그림 위치: [위, 왼쪽, 아래, 오른쪽] 0~1000, 넓이·높이 5 이상(0.5%) */
export function boxOf(v: unknown): Box | null {
  if (!Array.isArray(v) || v.length !== 4 || !v.every((x) => typeof x === "number" && Number.isFinite(x) && x >= 0 && x <= 1000)) return null;
  const [t, l, b, r] = v as number[];
  return b - t >= 5 && r - l >= 5 ? [t, l, b, r] : null;
}

interface TQ { key: string; figs: { page: string; box: Box }[]; bad: number }
/** 쪽 원문들(쪽 차례) → 원문 문항(번호·그림). 쪽 넘김으로 이어진 같은 번호는 하나로 */
function transcriptQs(pages: { page_key: string; t: unknown }[]): TQ[] {
  const out: TQ[] = [];
  for (const p of pages) {
    const qs = (p.t as { questions?: unknown } | null)?.questions;
    if (!Array.isArray(qs)) continue;
    qs.forEach((q0, i) => {
      const q = (q0 ?? {}) as { number?: unknown; blocks?: unknown };
      const key = numKey(q.number), figs: TQ["figs"] = [];
      let bad = 0;
      for (const b of Array.isArray(q.blocks) ? q.blocks as { type?: unknown; box?: unknown }[] : []) {
        if (b?.type !== "figure") continue;
        const box = boxOf(b.box);
        if (box) figs.push({ page: p.page_key, box }); else bad++;
      }
      const last = out.at(-1);
      if (i === 0 && key && last?.key === key) { last.figs.push(...figs); last.bad += bad; } else out.push({ key, figs, bad });
    });
  }
  return out;
}

/** 확정할 때: 저장된 문항(차례대로)과 원문을 이어 q_map 을 만든다 */
export async function buildQmap(tx: Tx, runId: number, paperId: number): Promise<Qmap> {
  const rows = await tx`select seq, no, content from exam_analysis.paper_questions where paper_id = ${paperId} order by seq`;
  const pages = await tx`select page_key, coalesce(transcript_edit, transcript) as t from exam_analysis.ai_pages where run_id = ${runId} order by seq`;
  const tqs = transcriptQs(pages as unknown as { page_key: string; t: unknown }[]);
  const tCount = new Map<string, number>(), sCount = new Map<string, number>();
  for (const q of tqs) if (q.key) tCount.set(q.key, (tCount.get(q.key) ?? 0) + 1);
  for (const r of rows) { const k = numKey(r.no); if (k) sCount.set(k, (sCount.get(k) ?? 0) + 1); }
  const qs: QmapQ[] = [];
  for (const r of rows) qs.push({ seq: r.seq as number, no: r.no as string, fp: await contentFp(r.content), figs: [] });
  const loose = { nolink: 0, bad: 0 };
  for (const t of tqs) {
    loose.bad += t.bad;
    if (!t.figs.length) continue;
    const at = t.key && tCount.get(t.key) === 1 && sCount.get(t.key) === 1 ? qs.find((q) => numKey(q.no) === t.key) : undefined;
    if (at) at.figs.push(...t.figs); else loose.nolink += t.figs.length;
  }
  return { v: 2, qs, loose };
}

/** 내려받을 때: 확정 q_map + 지금 문항 → 줄 번호(id)마다 그림. 쪽 그림이 없는 쪽(스캔 PDF)은 pdf 로 셈 */
export async function figuresNow(tx: Tx, runId: number, qm: Qmap, paperId: number, isPdf: (path: string) => boolean) {
  const rows = await tx`select id::int as id, content from exam_analysis.paper_questions where paper_id = ${paperId} order by seq`;
  const byFp = new Map<string, number[]>();
  for (const r of rows) { const f = await contentFp(r.content); if (f) byFp.set(f, [...(byFp.get(f) ?? []), r.id as number]); }
  const mapFp = new Map<string, number>();
  for (const q of qm.qs) if (q.fp) mapFp.set(q.fp, (mapFp.get(q.fp) ?? 0) + 1);
  const lost: Lost = { nolink: qm.loose.nolink, bad: qm.loose.bad, changed: 0, same: 0, pdf: 0 };
  let total = qm.loose.nolink + qm.loose.bad;
  const want: { row_id: number; page: string; box: Box }[] = [];
  for (const q of qm.qs) {
    if (!q.figs.length) continue;
    total += q.figs.length;
    const ids = q.fp ? byFp.get(q.fp) ?? [] : [];
    if (!ids.length) lost.changed += q.figs.length;
    else if (ids.length > 1 || (mapFp.get(q.fp) ?? 0) > 1) lost.same += q.figs.length;
    else for (const f of q.figs) want.push({ row_id: ids[0], ...f });
  }
  const keys = [...new Set(want.map((f) => f.page))];
  const ps = keys.length ? await tx`select page_key, coalesce(nullif(fixed_path, ''), image_path) as path from exam_analysis.ai_pages where run_id = ${runId} and page_key = any(${keys})` : [];
  const path = new Map(ps.map((p) => [p.page_key as string, p.path as string]));
  const figs = want.filter((f) => {
    const p = path.get(f.page);
    if (p && !isPdf(p)) return true;
    if (p) lost.pdf++; else lost.changed++;
    return false;
  });
  const pages = Object.fromEntries([...new Set(figs.map((f) => f.page))].map((k) => [k, path.get(k)!]));
  return { total, figs, pages, lost };
}
