// 온라인 진단 › 통계(성적·온라인 진단 보기): 탭 둘 — 문항 통계(이 파일) · 학생 통계(stats_students.ts, 주소 조건 t=students). 원본 switchStatsMode.
//   문항 통계 = 시험지 짜임(원본 calculateQuestionStats 10628 · renderStatsCharts 10658: 총 문항 · 총 배점 · 영역별 문항과 배점 ·
//   영역·유형·난이도 분포 도넛 · 배점별 막대) + 응시 결과(제출한 응시 — 응시 수 · 총점 평균·최고·최저 · 영역·난이도 평균 정답률 ·
//   점수 분포(만점 대비 10% 칸) · 문항별 정답률. 채점 중인 응시는 수만 세고 평균에서 뺀다).
//   서버: diagStats(supabase/functions/api/areas/diag/stats.ts).
import { html, nothing, type TemplateResult } from "lit-html";
import { api } from "../../shared/core/api";
import { DIFFS, SECTION_KO, SECTIONS } from "../../shared/core/diag_calc";
import { href, withQ } from "../../shared/core/route";
import { kpiGrid } from "../../shared/ui/kpi";
import { table } from "../../shared/ui/table";
import { errMsg } from "../../shared/ui/ui";
import type { App } from "../../shell/app";
import { head, type Tab, withHead } from "../../shell/layout";
import { S } from "./bank/state";
import { donut, groupBars } from "./charts";
import { paperChip, pickFirst, pt, waiting } from "./common";
import { enterNo, newest } from "./bank/fresh";
import { studentStats } from "./stats_students";

interface Stats {
  count: number; graded: number; ungraded: number; total: { avg: number | null; top: number | null; low: number | null; /** 시험지의 지금 만점 */ max: number | null; /** 만점이 다른 응시(배점을 고치기 전에 본 것) 수 */ other_max?: number };
  sections: { key: string; ko: string; rate: number | null }[]; difficulties: { key: string; rate: number | null }[]; bins: { from: number; n: number }[];
  questions: { no: number; /** 시험지에서 삭제한 문항(번호는 응시 때 것) */ gone: boolean; section: string; difficulty: string; n: number; rate: number | null; correct: number }[];
  composition: { section: string; qtype: string; difficulty: string; score: number }[];
}
const C = { ws: "", pid: -1, at: 0, data: null as Stats | null, err: "" }, turn = newest();

async function load(app: App): Promise<void> {
  C.pid = S.pid; C.at = enterNo();
  const on = turn();
  try { const d = await api<Stats>("diagStats", { paper_id: S.pid }); if (!on()) return; C.data = d; C.err = ""; } catch (e) { if (!on()) return; C.err = errMsg(e); }
  app.redraw();
}
const rate = (r: number | null) => (r == null ? "-" : `${pt(r)}%`);
/** 막대 하나(값 0~100%) */
const bar = (v: number | null): TemplateResult => html`<span class="diag-bar" aria-hidden="true"><i style=${`width:${Math.max(0, Math.min(100, v ?? 0))}%`}></i></span>`;
const ko = (s: string) => SECTION_KO[s as keyof typeof SECTION_KO] ?? s;

/** 배점을 고치기 전에 본 응시(만점이 지금과 다름)가 평균에 든 수: 일부면 섞여 있다고, 모두면 모두라고 */
const maxNote = (n: number, all: number): string => (!n ? "" : n < all ? ` · 만점이 다른 응시 ${n}건도 섞여 있음` : ` · 응시 ${n}건${n > 1 ? " 모두" : "의"} 만점이 지금과 다름`);
export function statsMain(app: App): TemplateResult {
  if (C.ws !== app.ws) Object.assign(C, { ws: app.ws, pid: -1, data: null, err: "" });
  const tab = app.route.q.t === "students" ? "students" : "questions";
  const base = withQ(href(app.ws, "diag", "stats"), S.pid ? { p: S.pid } : {});
  const tabs: Tab[] = [{ key: "questions", label: "문항 통계", href: base }, { key: "students", label: "학생 통계", href: withQ(href(app.ws, "diag", "stats"), { ...(S.pid ? { p: S.pid } : {}), t: "students" }) }];
  if (!S.pid) return withHead(head({ title: "통계", tabs, tab }), pickFirst("이 시험지의 통계", app.ws));
  if (tab === "students") return studentStats(app, tabs);
  if (C.pid !== S.pid) { C.data = null; void load(app); } else if (C.at !== enterNo()) void load(app);
  const d = C.data;
  const hd = head({ title: "통계", chips: html`${paperChip()}`, tabs, tab, actions: html`<button class="btn" @click=${() => void load(app)}>다시 불러오기</button>` });
  if (!d) return withHead(hd, waiting(C.err, () => void load(app)));
  const peak = Math.max(1, ...d.bins.map((b) => b.n));
  return withHead(hd, html`<div class="content diag" data-testid="diag-stats">
    <h3 class="diag-h4">응시 결과</h3>
    ${kpiGrid([
      { k: "제출한 응시", v: `${d.count}명`, s: d.ungraded ? `채점 중 ${d.ungraded}명은 평균에서 뺌` : undefined },
      { k: "총점 평균", v: d.total.avg == null ? "-" : `${pt(d.total.avg)}점`, s: d.total.max != null ? `만점 ${pt(d.total.max)}점${maxNote(d.total.other_max ?? 0, d.graded)}` : undefined },
      { k: "최고", v: d.total.top == null ? "-" : `${pt(d.total.top)}점` },
      { k: "최저", v: d.total.low == null ? "-" : `${pt(d.total.low)}점` },
    ], 4)}
    ${/* 문항별 정답률이 이 화면의 주된 일(많이 틀린 문제) — 요약 숫자 바로 아래. 시험지 짜임(응시와 무관)은 맨 끝(찾기 시험 12-26: 1280 에서 첫 화면에 안 보였다) */ nothing}
    <div class="card" data-testid="diag-stats-questions"><div class="ch"><h3>문항별 정답률</h3>${d.questions.length ? nothing : html`<span class="note">문항별 점수가 있는 응시가 없습니다.</span>`}</div><div class="cb flush ds-full">${table(d.questions, [
      { key: "no", label: "번호", value: (q) => Number(q.no), num: true, cell: (q) => (q.gone ? html`${q.no} <span class="note">삭제한 문항</span>` : html`${q.no}`) },
      { key: "sec", label: "영역", value: (q) => q.section, cell: (q) => ko(q.section) },
      { key: "dif", label: "난이도", value: (q) => q.difficulty },
      { key: "n", label: "채점한 수", value: (q) => q.n, num: true },
      { key: "correct", label: "만점 수", value: (q) => q.correct, num: true },
      { key: "rate", label: "정답률", value: (q) => q.rate, num: true, high: true, cell: (q) => html`${bar(q.rate)} ${rate(q.rate)}` },
    ], { sort: "no", desc: false }, { redraw: app.redraw, empty: "문항이 없습니다." })}</div></div>
    <div class="diag-two">
      <div class="card"><div class="ch"><h3>영역별 평균 정답률</h3></div><div class="cb flush ds-full">${table(d.sections, [
        { key: "ko", label: "영역", value: (s) => s.ko, left: true },
        { key: "rate", label: "정답률", value: (s) => s.rate, num: true, high: true, cell: (s) => html`${bar(s.rate)} ${rate(s.rate)}` },
      ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
      <div class="card"><div class="ch"><h3>난이도별 평균 정답률</h3></div><div class="cb flush ds-full">${table(d.difficulties, [
        { key: "key", label: "난이도", value: (s) => s.key },
        { key: "rate", label: "정답률", value: (s) => s.rate, num: true, high: true, cell: (s) => html`${bar(s.rate)} ${rate(s.rate)}` },
      ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
    </div>
    <div class="card"><div class="ch"><h3>점수 분포</h3><span class="note">만점 대비 10% 칸</span></div><div class="cb flush ds-full">${table(d.bins, [
      { key: "from", label: "구간", value: (b) => b.from, cell: (b) => `${b.from}~${b.from === 90 ? 100 : b.from + 10}%` },
      { key: "n", label: "인원", value: (b) => b.n, num: true, cell: (b) => html`${bar((b.n / peak) * 100)} ${b.n}명` },
    ], { sort: "", desc: false }, { redraw: app.redraw })}</div></div>
    ${composition(d.composition)}
  </div>`);
}

/** 수 세기(정한 차례 먼저, 그 밖은 나온 차례) */
function countBy<T>(xs: T[], key: (x: T) => string, order: readonly string[] = []): { label: string; n: number }[] {
  const m = new Map<string, number>(order.map((k) => [k, 0]));
  for (const x of xs) m.set(key(x), (m.get(key(x)) ?? 0) + 1);
  return [...m].filter(([, n]) => n > 0).map(([label, n]) => ({ label, n }));
}

/** 시험지 짜임(문항 DB 기준 — 응시와 무관) */
function composition(qs: Stats["composition"]): TemplateResult {
  if (!qs.length) return html`<div class="card"><div class="empty">이 시험지에 문항이 아직 없습니다.</div></div>`;
  const total = qs.reduce((a, q) => a + Number(q.score || 0), 0);
  const secs = countBy(qs, (q) => q.section, SECTIONS).map((s) => ({ ...s, label: ko(s.label), pts: qs.filter((q) => ko(q.section) === ko(s.label)).reduce((a, q) => a + Number(q.score || 0), 0) }));
  const scores = countBy(qs, (q) => pt(Number(q.score)), []).sort((a, b) => Number(a.label) - Number(b.label));
  return html`<h3 class="diag-h4">시험지 짜임</h3>
    <p class="ds-sum"><span>총 문항 <b>${qs.length}개</b></span><span>총 배점 <b>${pt(total)}점</b></span>
      <span>영역별 문항과 배점: ${secs.map((s) => html`<span class="nw">${s.label} ${s.n}개(${pt(s.pts)}점)</span> `)}</span></p>
    <div class="ds-grid" data-testid="diag-stats-composition">
      <div class="card"><div class="ch"><h3>영역별 분포</h3></div><div class="cb">${donut(secs, "영역별 문항 수")}</div></div>
      <div class="card"><div class="ch"><h3>유형별 분포</h3></div><div class="cb">${donut(countBy(qs, (q) => q.qtype || "객관형", ["객관형", "주관형"]), "유형별 문항 수")}</div></div>
      <div class="card"><div class="ch"><h3>난이도별 분포</h3></div><div class="cb">${donut(countBy(qs, (q) => q.difficulty || "중", DIFFS), "난이도별 문항 수")}</div></div>
      <div class="card"><div class="ch"><h3>배점별 분포</h3></div><div class="cb">${groupBars(scores.map((s) => `${s.label}점`), [{ label: "문항 수", i: 0 }], scores.map((s) => [s.n]), { label: "배점별 문항 수", h: 180, int: true })}</div></div>
    </div>`;
}
