// 온라인 진단 › 통계(성적·온라인 진단 보기): 고른 시험지의 제출한 응시(삭제한 것 빼고) — 응시 수 · 총점 평균·최고·최저 ·
//   영역·난이도 평균 정답률 · 점수 분포(만점 대비 10% 칸) · 문항별 정답률. 채점 중인 응시는 수만 세고 평균에서 뺀다.
//   서버: diagStats(supabase/functions/api/areas/diag/stats.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { SECTION_KO } from "../../shared/core/diag_calc";
import { kpiGrid } from "../../shared/ui/kpi";
import { table } from "../../shared/ui/table";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { paperChip, pickFirst, pt, waiting } from "./common";

interface Stats {
  count: number; graded: number; ungraded: number; total: { avg: number | null; top: number | null; low: number | null; max: number | null };
  sections: { key: string; ko: string; rate: number | null }[]; difficulties: { key: string; rate: number | null }[]; bins: { from: number; n: number }[];
  questions: { no: number; section: string; difficulty: string; n: number; rate: number | null; correct: number }[];
}
const C = { ws: "", pid: -1, data: null as Stats | null, err: "" };

async function load(app: App): Promise<void> {
  C.pid = S.pid;
  try { C.data = await api<Stats>("diagStats", { paper_id: S.pid }); C.err = ""; } catch (e) { C.err = errMsg(e); }
  app.redraw();
}
const rate = (r: number | null) => (r == null ? "-" : `${pt(r)}%`);
/** 막대 하나(값 0~100%) */
const bar = (v: number | null): TemplateResult => html`<span class="diag-bar" aria-hidden="true"><i style=${`width:${Math.max(0, Math.min(100, v ?? 0))}%`}></i></span>`;

export function statsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, data: null, err: "" });
  if (!S.pid) return withHead(head({ title: "통계" }), pickFirst("이 시험지의 통계", app.ws));
  if (C.pid !== S.pid) { C.data = null; void load(app); }
  const d = C.data;
  const hd = head({ title: "통계", chips: html`${paperChip()}`, actions: html`<button class="btn" @click=${() => void load(app)}>새로 불러오기</button>` });
  if (!d) return withHead(hd, waiting(C.err, () => void load(app)));
  const peak = Math.max(1, ...d.bins.map((b) => b.n));
  return withHead(hd, html`<div class="content diag" data-testid="diag-stats">
    ${kpiGrid([
      { k: "제출한 응시", v: `${d.count}명`, s: d.ungraded ? `채점 중 ${d.ungraded}명은 평균에서 뺌` : undefined },
      { k: "총점 평균", v: d.total.avg == null ? "-" : `${pt(d.total.avg)}점`, s: d.total.max != null ? `만점 ${pt(d.total.max)}점` : undefined },
      { k: "최고", v: d.total.top == null ? "-" : `${pt(d.total.top)}점` },
      { k: "최저", v: d.total.low == null ? "-" : `${pt(d.total.low)}점` },
    ], 4)}
    <div class="diag-two">
      <div class="card"><div class="ch"><h3>영역별 평균 정답률</h3></div><div class="cb flush">${table(d.sections, [
        { key: "ko", label: "영역", value: (s) => s.ko, left: true },
        { key: "rate", label: "정답률", value: (s) => s.rate, num: true, cell: (s) => html`${bar(s.rate)} ${rate(s.rate)}` },
      ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
      <div class="card"><div class="ch"><h3>난이도별 평균 정답률</h3></div><div class="cb flush">${table(d.difficulties, [
        { key: "key", label: "난이도", value: (s) => s.key },
        { key: "rate", label: "정답률", value: (s) => s.rate, num: true, cell: (s) => html`${bar(s.rate)} ${rate(s.rate)}` },
      ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
    </div>
    <div class="card"><div class="ch"><h3>점수 분포</h3><span class="note">만점 대비 10% 칸</span></div><div class="cb flush">${table(d.bins, [
      { key: "from", label: "구간", value: (b) => b.from, cell: (b) => `${b.from}~${b.from === 90 ? 100 : b.from + 10}%` },
      { key: "n", label: "인원", value: (b) => b.n, num: true, cell: (b) => html`${bar((b.n / peak) * 100)} ${b.n}명` },
    ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
    <div class="card"><div class="ch"><h3>문항별 정답률</h3>${d.questions.length ? nothing : html`<span class="note">문항별 점수가 있는 응시가 없습니다.</span>`}</div><div class="cb flush">${table(d.questions, [
      { key: "no", label: "번호", value: (q) => q.no, num: true },
      { key: "sec", label: "영역", value: (q) => q.section, cell: (q) => SECTION_KO[q.section as keyof typeof SECTION_KO] ?? q.section },
      { key: "dif", label: "난이도", value: (q) => q.difficulty },
      { key: "n", label: "채점한 수", value: (q) => q.n, num: true },
      { key: "correct", label: "만점 수", value: (q) => q.correct, num: true },
      { key: "rate", label: "정답률", value: (q) => q.rate, num: true, cell: (q) => html`${bar(q.rate)} ${rate(q.rate)}` },
    ], { sort: "no", desc: false }, { redraw: app.redraw, empty: "문항이 없습니다." })}</div></div>
  </div>`);
}
